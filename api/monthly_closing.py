from __future__ import annotations

import os
import uuid
import tempfile
import json
import io
import cgi
import base64
import sys
import re
import datetime
import urllib.request
import http.client
import urllib.parse
import urllib.error
from urllib.parse import urlparse, parse_qs, quote
from pathlib import Path
from http.server import BaseHTTPRequestHandler

TMP = Path(tempfile.gettempdir())
ROOT = Path(__file__).parent.parent
TEMPLATE_PATH = ROOT / "monthly_closing_template.xlsx"

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SECRET_KEY = os.environ.get("SUPABASE_SECRET_KEY", "")
BUCKET = "contracts"  # 계약서류와 같은 버킷을 재사용, monthly_closing/ 하위 경로만 다르게

SHEET_FIELD_MAP = {
    "bs_file": "재무상태표",
    "is_file": "손익계산서",
    "pl_current_file": "기간별손익계산서",
    "pl_prior_file": "기간별손익계산서(전년동기)",
}


class SupabaseError(Exception):
    def __init__(self, status, body):
        self.status = status
        self.body = body
        super().__init__(f"Supabase error {status}: {body}")


import threading
_tl = threading.local()   # 동시 조회를 위해 스레드마다 연결을 따로 유지(같은 인스턴스 안에서는 재사용)
_supabase_host = None


def _get_supabase_connection():
    """Supabase REST 호출마다 새 TLS 연결을 맺지 않도록 스레드별로 연결을 재사용해서 왕복 지연을 줄임."""
    global _supabase_host
    if _supabase_host is None:
        _supabase_host = urllib.parse.urlsplit(SUPABASE_URL).netloc
    if getattr(_tl, "conn", None) is None:
        _tl.conn = http.client.HTTPSConnection(_supabase_host, timeout=15)
    return _tl.conn


def rest_request(method, path, body=None, prefer=None):
    full_path = f"/rest/v1/{urllib.parse.quote(path, safe='?&=,.*:()!~%/')}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "apikey": SUPABASE_SECRET_KEY,
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    last_error = None
    for attempt in range(2):
        try:
            conn = _get_supabase_connection()
            conn.request(method, full_path, body=data, headers=headers)
            resp = conn.getresponse()
            raw = resp.read()
            if resp.status >= 400:
                raise SupabaseError(resp.status, raw.decode("utf-8", "ignore"))
            return json.loads(raw) if raw else None
        except SupabaseError:
            raise
        except Exception as e:
            _tl.conn = None
            last_error = e
            continue
    raise SupabaseError(0, f"Supabase 연결 실패: {last_error}")


def storage_upload(path, data_bytes, content_type):
    url = f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{quote(path)}"
    req = urllib.request.Request(url, data=data_bytes, method="POST", headers={
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "apikey": SUPABASE_SECRET_KEY,
        "Content-Type": content_type or "application/octet-stream",
        "x-upsert": "true",
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read())


def storage_delete(path):
    if not path:
        return
    url = f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{quote(path)}"
    req = urllib.request.Request(url, method="DELETE", headers={
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "apikey": SUPABASE_SECRET_KEY,
    })
    try:
        urllib.request.urlopen(req, timeout=15)
    except urllib.error.HTTPError:
        pass
    except urllib.error.URLError:
        pass


def storage_sign_url(path, expires_in=3600):
    if not path:
        return None
    url = f"{SUPABASE_URL}/storage/v1/object/sign/{BUCKET}/{quote(path)}"
    body = json.dumps({"expiresIn": expires_in}).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "apikey": SUPABASE_SECRET_KEY,
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            result = json.loads(resp.read())
        signed_path = result.get("signedURL", "")
        return f"{SUPABASE_URL}/storage/v1{signed_path}" if signed_path else None
    except Exception:
        return None


def _summary_path(storage_path):
    """확정본 엑셀(xxx.xlsx)과 짝이 되는 인쇄용 요약 파일 경로(xxx.summary.json)."""
    base = storage_path[:-5] if str(storage_path).endswith(".xlsx") else str(storage_path)
    return base + ".summary.json"


def _read_saved_summary(storage_path):
    url = storage_sign_url(_summary_path(storage_path))
    if not url:
        return None
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            return json.loads(resp.read())
    except Exception:
        return None


def _cors_headers():
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-HR-Password",
        "Content-Type": "application/json",
    }


def _get_saved_remarks_map():
    """DB에 저장된 최신 내역(비고) 값들을 {account_key: note} 형태로 가져옴.
    예전에는 키가 "계정명"만이었는데, 지금은 같은 이름이 여러 번 나오는 경우를 구분하려고
    "계정명|몇번째" 형식으로 바뀜 — 예전 방식으로 저장해두셨던 값도 잃어버리지 않도록,
    새 키(예: "임차보증금|1")로 못 찾으면 예전 순수 이름 키("임차보증금")도 같이 봐줌."""
    rows = rest_request("GET", "monthly_closing_remarks?select=account_key,note") or []
    result = {r["account_key"]: r.get("note") for r in rows}
    legacy_map = {k: v for k, v in result.items() if "|" not in k}
    for key in list(result.keys()):
        if "|" in key:
            base = key.rsplit("|", 1)[0]
            if base in legacy_map and key not in result:
                result[key] = legacy_map[base]
    return result


def _save_remarks_map(remarks_list):
    """remarks_list: [{account_key, account_label, note}, ...] — DB에 upsert.
    같은 계정과목명이 여러 시트(재무상태표(내역)/전월대비증감 등)나 한 시트 안에서
    중복으로 들어올 수 있는데, 한 번의 upsert 요청 안에 같은 키가 두 번 이상 있으면
    PostgreSQL이 "ON CONFLICT DO UPDATE command cannot affect row a second time" 오류를
    내므로, 저장 직전에 계정과목명 기준으로 중복을 미리 걸러냄(나중 값이 최종 반영됨)."""
    if not remarks_list:
        return
    deduped = {}
    for r in remarks_list:
        key = r.get("account_key")
        if not key:
            continue
        deduped[key] = {
            "account_key": key,
            "account_label": r.get("account_label") or key,
            "note": r.get("note") or None,
            "updated_at": datetime.datetime.utcnow().isoformat(),
        }
    body = list(deduped.values())
    if body:
        rest_request(
            "POST", "monthly_closing_remarks?on_conflict=account_key",
            body=body, prefer="resolution=merge-duplicates",
        )


HR_PASSWORD = os.environ.get("HR_PASSWORD", "")

# ───────────────────────── 자금현황(전표) 기능 ─────────────────────────
# 분석및보고 화면의 /api/ledger 요청이 이 파일로 들어온다(vercel.json의 resource=ledger 라우트).
# Vercel 무료 플랜의 함수 12개 제한 때문에 별도 .py 파일을 만들지 않고 이 파일에 합쳐 둠.
MAX_DAILY_DAYS = 93
CASH_NAME_HINTS = ("현금", "보통예금", "당좌예금", "별단예금", "외화예금", "제예금")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class BadRequest(Exception):
    pass


class NotConfigured(Exception):
    pass


# 더존 API 연동 준비 상태. fetch_douzone_vouchers를 구현하고 필요한 환경변수를 넣은 뒤 True로 바꾼다.
API_READY = False


def rpc(name, params):
    return rest_request("POST", f"rpc/{name}", body=params) or []


def check_password(candidate):
    return bool(HR_PASSWORD) and candidate == HR_PASSWORD


# ───────────────────────── 유틸 ─────────────────────────
def num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def parse_date(s, name="date"):
    if not s or not DATE_RE.match(s):
        raise BadRequest(f"{name} 형식이 올바르지 않습니다(YYYY-MM-DD).")
    try:
        return datetime.date.fromisoformat(s)
    except ValueError:
        raise BadRequest(f"{name} 값이 올바르지 않습니다.")


def guess_type(code, name):
    """계정 분류 초기 추정(설정 화면에서 수정 가능).
    더존 iCUBE 5자리 코드 체계: 10000~24999 자산, 25000~32999 부채, 33000~39999 자본,
    40000~44999 수익(매출), 45000 이상 비용. 90000번대(영업외)는 이름이 수익·이익·차익으로 끝나면 수익.
    5자리가 아닌 코드는 첫 자리(1자산 2부채 3자본 4수익 그 외 비용)로 추정."""
    name = name or ""
    digits = re.sub(r"\D", "", code or "")
    if len(digits) >= 5:
        n = int(digits[:5])
        if n < 25000:
            return "asset"
        if n < 33000:
            return "liability"
        if n < 40000:
            return "equity"
        if n < 45000:
            return "revenue"
        if n >= 90000 and re.search(r"(수익|이익|차익|환입|수입)$", name) and "손실" not in name:
            return "revenue"
        return "expense"
    first = (code or "0")[:1]
    t = {"1": "asset", "2": "liability", "3": "equity", "4": "revenue"}.get(first, "expense")
    if t == "expense" and re.search(r"(수익|이익|차익)$", name) and "손실" not in name:
        t = "revenue"
    return t


def guess_cash(code, name):
    name = name or ""
    return (code or "")[:1] == "1" and any(h in name for h in CASH_NAME_HINTS)


def seed_accounts(rows):
    """새 계정코드를 계정 분류표에 추가(이미 있으면 건드리지 않음)."""
    seen = {}
    for r in rows:
        code = r.get("account_code")
        if code and code not in seen:
            seen[code] = r.get("account_name") or ""
    if not seen:
        return
    payload = [
        {
            "account_code": c,
            "account_name": n,
            "acct_type": guess_type(c, n),
            "is_cash": guess_cash(c, n),
        }
        for c, n in seen.items()
    ]
    rest_request(
        "POST", "ledger_accounts?on_conflict=account_code", body=payload,
        prefer="resolution=ignore-duplicates,return=minimal",
    )


def clean_voucher_row(r, idx):
    d = str(r.get("voucher_date") or "")[:10]
    if not DATE_RE.match(d):
        raise BadRequest(f"{idx + 1}번째 행: 일자 형식 오류({d!r})")
    code = str(r.get("account_code") or "").strip()
    if not code:
        raise BadRequest(f"{idx + 1}번째 행: 계정코드가 비어 있습니다.")

    def s(key, limit=200):
        v = r.get(key)
        v = "" if v is None else str(v).strip()
        return v[:limit] or None

    debit, credit = num(r.get("debit")), num(r.get("credit"))
    if debit < 0 or credit < 0:
        # 음수 입력은 반대편으로 옮겨 항상 양수로 저장
        debit, credit = (debit if debit > 0 else -credit if credit < 0 else 0), (credit if credit > 0 else -debit if debit < 0 else 0)
    try:
        line_no = int(r.get("line_no") or 1)
    except (TypeError, ValueError):
        line_no = 1
    return {
        "voucher_date": d,
        "voucher_no": (s("voucher_no", 40) or ""),
        "line_no": line_no,
        "account_code": code[:40],
        "account_name": s("account_name"),
        "debit": round(debit, 2),
        "credit": round(credit, 2),
        "partner_code": s("partner_code", 60),
        "partner_name": s("partner_name"),
        "dept_code": s("dept_code", 60),
        "dept_name": s("dept_name"),
        "summary": s("summary", 500),
    }


def fetch_douzone_vouchers(date_from, date_to):
    """더존 API에서 date_from~date_to 전표를 가져온다. (API 안내서를 받은 뒤 구현)

    반환: 분개 한 줄당 dict 리스트. 키는 엑셀 업로드와 동일하다.
      voucher_date('YYYY-MM-DD'), voucher_no, line_no, account_code, account_name,
      debit, credit, partner_code, partner_name, dept_code, dept_name, summary
    인증키 등은 코드에 쓰지 말고 Vercel 환경변수(os.environ)에서 읽는다. (저장소가 공개)
    """
    raise NotConfigured("더존 API 연동이 아직 설정되지 않았습니다. API 안내서 확인 후 연결할 예정입니다.")


# ───────────────────────── 조회 ─────────────────────────
CLAIM_RE = re.compile(r"미수|받을어음")


def _is_claim(name):
    """받을어음·미수금 등 채권 계정: 현금성으로 지정돼 있어도 자금(유동) 합계·입출금에서는 뺀다"""
    return bool(CLAIM_RE.search(name or ""))


def _par(*fns):
    """서로 의존하지 않는 DB 조회를 동시에 실행 (순차 왕복 지연 제거). 결과는 넘긴 순서대로."""
    from concurrent.futures import ThreadPoolExecutor
    if len(fns) == 1:
        return [fns[0]()]
    with ThreadPoolExecutor(max_workers=min(len(fns), 8)) as ex:
        futs = [ex.submit(f) for f in fns]
        return [f.result() for f in futs]


def balances_asof(day, cash_only=True):
    """day 마감 시점의 계정별 잔액 {code: (name, ending)}"""
    rows = rpc("ledger_trial_balance", {"p_to": day.isoformat(), "p_cash_only": cash_only})
    return {r["account_code"]: (r.get("account_name") or r["account_code"], num(r["ending"])) for r in rows}


def action_status():
    def optional(path):
        try:
            return rest_request("GET", path) or []
        except SupabaseError:
            return None  # 129·130 SQL 실행 전
    uploads, opening, last_v, first_v, accts, pl, po = _par(
        lambda: rest_request("GET", "ledger_uploads?select=*&order=created_at.desc&limit=30") or [],
        lambda: rest_request("GET", "ledger_opening?select=as_of_date&order=as_of_date.desc&limit=1") or [],
        lambda: rest_request("GET", "ledger_vouchers?select=voucher_date&committed=eq.true&order=voucher_date.desc&limit=1") or [],
        lambda: rest_request("GET", "ledger_vouchers?select=voucher_date&committed=eq.true&order=voucher_date.asc&limit=1") or [],
        lambda: rest_request("GET", "ledger_accounts?select=account_code,is_cash") or [],
        lambda: optional("ledger_pl_lines?select=kind,fiscal_year&row_no=eq.1&period_no=eq.0&order=fiscal_year.desc"),
        lambda: optional("ledger_partner_opening?select=as_of_date&order=as_of_date.desc&limit=1"),
    )
    pl = pl or []
    partner_as_of = po[0]["as_of_date"] if po else None
    return {
        "ok": True,
        "uploads": uploads,
        "opening_as_of": opening[0]["as_of_date"] if opening else None,
        "voucher_first": first_v[0]["voucher_date"] if first_v else None,
        "voucher_last": last_v[0]["voucher_date"] if last_v else None,
        "account_count": len(accts),
        "cash_account_count": sum(1 for a in accts if a.get("is_cash")),
        "partner_opening_as_of": partner_as_of,
        "pl_reports": [{"kind": r["kind"], "year": r["fiscal_year"]} for r in pl],
        "api_ready": API_READY,
    }


def _rpc_or_none(name, params):
    """138 마이그레이션 전이면 None"""
    try:
        return rpc(name, params)
    except Exception:
        return None


def _rpc_or_empty(name, params):
    """137 마이그레이션 전에도 자금일보가 열리도록, 함수가 없으면 빈 결과로 대신한다."""
    try:
        return rpc(name, params)
    except Exception:
        return []


def build_daily(date_from, date_to):
    """기간 내 일별 자금 흐름(계좌=계정+거래처 단위). 반환: (accounts, days)"""
    # Supabase는 한 번에 1000행까지만 돌려주므로 15일씩 나눠서 조회 — 시작잔액·일별·이체 조회를 모두 동시에 실행
    chunks, cur = [], date_from
    while cur <= date_to:
        end = min(cur + datetime.timedelta(days=14), date_to)
        chunks.append((cur, end))
        cur = end + datetime.timedelta(days=1)
    res = _par(
        lambda: rpc("ledger_cash_partner_balance", {"p_to": (date_from - datetime.timedelta(days=1)).isoformat()}),
        lambda: rpc("ledger_cash_transfers", {"p_from": date_from.isoformat(), "p_to": date_to.isoformat()}),
        lambda: _rpc_or_empty("ledger_cash_transfers_all", {"p_from": date_from.isoformat(), "p_to": date_to.isoformat()}),
        *[(lambda c=c: rpc("ledger_cash_daily_p", {"p_from": c[0].isoformat(), "p_to": c[1].isoformat()})) for c in chunks])
    start, trows, trows_all = res[0], res[1], res[2]
    daily = [r for part in res[3:] for r in part]
    names, subs, running = {}, {}, {}
    for r in start:
        k = f"{r['account_code']}|{r['partner_code']}"
        names[k] = r.get("partner_name") or r["partner_code"] or "(거래처 미지정)"
        subs[k] = r.get("account_name") or r["account_code"]
        running[k] = num(r["ending"])

    transfers = {r["d"]: num(r["amount"]) for r in trows}
    transfers_all = {r["d"]: num(r["amount"]) for r in trows_all}

    by_day = {}
    for r in daily:
        k = f"{r['account_code']}|{r['partner_code']}"
        names.setdefault(k, r.get("partner_name") or r["partner_code"] or "(거래처 미지정)")
        subs.setdefault(k, r.get("account_name") or r["account_code"])
        running.setdefault(k, 0.0)
        by_day.setdefault(r["d"], {})[k] = (num(r["debit"]), num(r["credit"]))
    keys = sorted(running)
    liq_keys = [k for k in keys if not _is_claim(subs.get(k))]

    days = []
    d = date_from
    while d <= date_to:
        key = d.isoformat()
        prev_total = sum(running[k] for k in liq_keys)
        all_prev = sum(running[k] for k in keys)
        gross_in = gross_out = all_in = all_out = 0.0
        per = {}
        for k in keys:
            dr, cr = by_day.get(key, {}).get(k, (0.0, 0.0))
            running[k] += dr - cr
            all_in += dr
            all_out += cr
            if not _is_claim(subs.get(k)):
                gross_in += dr
                gross_out += cr
            per[k] = {"in": dr, "out": cr, "balance": running[k]}
        tr = transfers.get(key, 0.0)
        days.append({
            "date": key,
            "prev_balance": prev_total,
            "in": gross_in - tr,
            "out": gross_out - tr,
            "transfer": tr,
            "transfer_all": transfers_all.get(key, 0.0),
            "all_prev": all_prev,
            "all_in": all_in - transfers_all.get(key, 0.0),
            "all_out": all_out - transfers_all.get(key, 0.0),
            "all_balance": sum(running[k] for k in keys),
            "balance": sum(running[k] for k in liq_keys),
            "accounts": per,
            "has_activity": key in by_day,
        })
        d += datetime.timedelta(days=1)

    # 기간 내내 잔액 0이고 입출금도 없는 계좌는 숨김
    start_bal = {k: num(r["ending"]) for r in start for k in [f"{r['account_code']}|{r['partner_code']}"]}
    live = [k for k in keys
            if abs(start_bal.get(k, 0.0)) >= 0.5
            or any(abs(x["accounts"][k]["balance"]) >= 0.5 or x["accounts"][k]["in"] or x["accounts"][k]["out"] for x in days)]
    accounts = [{"code": k, "name": names[k], "account": subs[k]} for k in live]
    return accounts, days


def action_fund(qs):
    dstr = qs.get("date", [""])[0]
    if not dstr:  # 날짜를 안 주면 전표가 있는 가장 최근 날짜 (화면이 상태 조회를 기다릴 필요가 없게)
        lv = rest_request("GET", "ledger_vouchers?select=voucher_date&committed=eq.true&order=voucher_date.desc&limit=1") or []
        dstr = lv[0]["voucher_date"] if lv else datetime.date.today().isoformat()
    day = parse_date(dstr)
    month_start = day.replace(day=1)
    trend_from = day - datetime.timedelta(days=89)
    (accounts, days), start_bal, tot, trs_rows = _par(
        lambda: build_daily(month_start, day),
        lambda: balances_asof(trend_from - datetime.timedelta(days=1)),
        lambda: _rpc_or_none("ledger_cash_daily_total_all", {"p_from": trend_from.isoformat(), "p_to": day.isoformat()}),
        lambda: _rpc_or_empty("ledger_cash_transfers_all", {"p_from": trend_from.isoformat(), "p_to": day.isoformat()}))
    if not days:
        raise BadRequest("조회 기간이 올바르지 않습니다.")
    today = days[-1]
    prev_balance = today["prev_balance"]
    acct_rows = []
    for a in accounts:
        t = today["accounts"][a["code"]]
        prev = t["balance"] - t["in"] + t["out"]
        acct_rows.append({
            "code": a["code"], "name": a["name"], "account": a.get("account", ""), "prev_balance": prev,
            "in": t["in"], "out": t["out"], "balance": t["balance"],
        })
    # 카드는 자금일보와 같은 기준(현금·예금·단기금융 + 받을어음·미수금, 내부 이동 제외)
    month_in = sum(x["all_in"] for x in days)
    month_out = sum(x["all_out"] for x in days)
    month_open = days[0]["all_prev"]

    # 최근 90일 추이(합계 잔액)
    if tot is None:  # 138 SQL 실행 전: 예전 방식(어음·미수금 제외)으로 대신 계산
        tot = rpc("ledger_cash_daily_total", {"p_from": trend_from.isoformat(), "p_to": day.isoformat()})
        trs_rows = rpc("ledger_cash_transfers", {"p_from": trend_from.isoformat(), "p_to": day.isoformat()})
        start_total = sum(v for n, v in start_bal.values() if not _is_claim(n))
    else:
        start_total = sum(v for n, v in start_bal.values())
    trs = {r["d"]: num(r["amount"]) for r in trs_rows}
    tmap = {r["d"]: (num(r["debit"]), num(r["credit"])) for r in tot}
    trend = []
    bal = start_total
    d = trend_from
    while d <= day:
        k = d.isoformat()
        dr, cr = tmap.get(k, (0.0, 0.0))
        bal += dr - cr
        t = trs.get(k, 0.0)
        trend.append({"date": k, "in": dr - t, "out": cr - t, "balance": bal})
        d += datetime.timedelta(days=1)

    return {
        "ok": True,
        "date": day.isoformat(),
        "total": {
            "balance": today["all_balance"], "prev_balance": today["all_prev"],
            "change": today["all_balance"] - today["all_prev"],
            "in": today["all_in"], "out": today["all_out"],
            "month_in": month_in, "month_out": month_out, "month_open": month_open,
        },
        "accounts": acct_rows,
        "trend": trend,
        "cash_account_count": len(accounts),
    }


def _cash_snapshot(day):
    """day 마감 시점 현금성 계좌(계정+거래처)별 잔액"""
    snap = []
    for r in rpc("ledger_cash_partner_balance", {"p_to": day.isoformat()}):
        snap.append({
            "code": f"{r['account_code']}|{r['partner_code']}",
            "name": r.get("partner_name") or r["partner_code"] or "(거래처 미지정)",
            "account": r.get("account_name") or r["account_code"],
            "balance": num(r["ending"]),
        })
    return snap


def action_cash_compare(qs):
    """현금성 자산 비교: 기준일(date)과 비교일(base)의 계좌별 잔액 + 그 사이 월별 입출금"""
    day = parse_date(qs.get("date", [""])[0] or datetime.date.today().isoformat(), "date")
    base = parse_date(qs.get("base", [""])[0], "base")
    if base >= day:
        raise BadRequest("비교일은 기준일보다 앞서야 합니다.")
    if (day - base).days > 1100:
        raise BadRequest("비교 기간은 최대 3년까지입니다.")
    first = rest_request("GET", "ledger_opening?select=as_of_date&order=as_of_date.asc&limit=1") or []
    earliest = first[0]["as_of_date"] if first else None
    base_ok = bool(earliest) and base >= datetime.date.fromisoformat(earliest)
    out = {"ok": True, "date": day.isoformat(), "base": base.isoformat(), "base_available": base_ok,
           "earliest_data": earliest, "current": _cash_snapshot(day), "base_snapshot": [], "flow": None}
    if not base_ok:
        return out
    out["base_snapshot"] = _cash_snapshot(base)
    start, tot, trs = base + datetime.timedelta(days=1), [], []
    cur = start
    while cur <= day:  # 하루 1행이지만 안전하게 90일씩 조회
        end = min(cur + datetime.timedelta(days=89), day)
        tot += rpc("ledger_cash_daily_total", {"p_from": cur.isoformat(), "p_to": end.isoformat()})
        trs += rpc("ledger_cash_transfers", {"p_from": cur.isoformat(), "p_to": end.isoformat()})
        cur = end + datetime.timedelta(days=1)
    tmap = {r["d"]: (num(r["debit"]), num(r["credit"])) for r in tot}
    tr = {r["d"]: num(r["amount"]) for r in trs}
    bal = sum(x["balance"] for x in out["base_snapshot"] if not _is_claim(x["account"]))
    months, d = {}, start
    tin = tout = ttr = 0.0
    while d <= day:
        k = d.isoformat()
        dr, cr = tmap.get(k, (0.0, 0.0))
        t = tr.get(k, 0.0)
        bal += dr - cr
        m = months.setdefault(k[:7], {"ym": k[:7], "in": 0.0, "out": 0.0, "balance": 0.0})
        m["in"] += dr - t
        m["out"] += cr - t
        m["balance"] = bal
        tin += dr - t
        tout += cr - t
        ttr += t
        d += datetime.timedelta(days=1)
    out["flow"] = {"in": tin, "out": tout, "transfer": ttr, "months": list(months.values())}
    return out


BRANCH_DEFAULT = ("본사", "영남", "강북", "강서", "부천", "동부", "강남")
FX_RE = re.compile(r"\b(USD|JPY|EUR|CNY|GBP|HKD|AUD|CAD|SGD|THB|VND)\b\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*[*xX×]\s*([0-9][0-9,]*(?:\.[0-9]+)?)", re.I)
TAIL_RE = re.compile(r"\[([^\]\[]{1,12})\]\s*$")


def parse_fx(summary):
    """적요에서 'USD 1,000.00 * 1,350.00' 형태를 찾아 (통화, 외화금액, 환율) 반환"""
    m = FX_RE.search(summary or "")
    if not m:
        return None
    return m.group(1).upper(), float(m.group(2).replace(",", "")), float(m.group(3).replace(",", ""))


def branch_of(partner_name, summary, known=BRANCH_DEFAULT):
    """거래처명 끝의 [지사] 꼬리표 → 적요 끝 [..:지사] → 적요 첫머리 '지사/' 순서로 지사를 추정"""
    m = TAIL_RE.search(partner_name or "")
    if m:
        return m.group(1)
    sm = (summary or "").strip()
    m = TAIL_RE.search(sm)
    if m:
        tag = re.split(r"[:;]", m.group(1))[-1].strip()
        if tag in known:
            return tag
    m = re.match(r"^(%s)[/\s]" % "|".join(known), sm)
    if m:
        return m.group(1)
    return "(지사 미지정)"


def _fetch_all(path):
    rows, offset = [], 0
    while offset < 20000:
        part = rest_request("GET", f"{path}&limit=1000&offset={offset}") or []
        rows += part
        if len(part) < 1000:
            break
        offset += 1000
    return rows


def action_cash_branch(qs):
    """현금(예금이 아닌 현금성 계정)의 지사별 전일잔액·입금·출금·잔액. ?from=&to="""
    to = parse_date(qs.get("to", [""])[0], "to")
    frm = parse_date(qs.get("from", [""])[0] or to.isoformat(), "from")
    accts = rest_request("GET", "ledger_accounts?select=account_code,account_name&is_cash=eq.true") or []
    codes = [a["account_code"] for a in accts if not re.search("예금|금융상품|적금|외화", a.get("account_name") or "")]
    if not codes:
        return {"ok": True, "branches": [], "codes": []}
    inlist = ",".join(codes)
    ob = rest_request("GET", f"ledger_opening?select=as_of_date&as_of_date=lte.{to.isoformat()}&order=as_of_date.desc&limit=1") or []
    odate = ob[0]["as_of_date"] if ob else None
    opening = 0.0
    if odate:
        for r in rest_request("GET", f"ledger_opening?select=balance&as_of_date=eq.{odate}&account_code=in.({inlist})") or []:
            opening += num(r["balance"])
    q = (f"ledger_vouchers?select=voucher_date,debit,credit,partner_name,summary&account_code=in.({inlist})"
         f"&committed=eq.true&voucher_date=lte.{to.isoformat()}")
    if odate:
        q += f"&voucher_date=gt.{odate}"
    rows = _fetch_all(q + "&order=voucher_date.asc,id.asc")
    known = set(BRANCH_DEFAULT)
    for r in rows:
        m = TAIL_RE.search(r.get("partner_name") or "")
        if m:
            known.add(m.group(1))
    agg = {}
    frm_s = frm.isoformat()
    for r in rows:
        b = branch_of(r.get("partner_name"), r.get("summary"), tuple(known))
        a = agg.setdefault(b, {"name": b, "prev": 0.0, "in": 0.0, "out": 0.0, "bal": 0.0})
        dr, cr = num(r["debit"]), num(r["credit"])
        a["bal"] += dr - cr
        if r["voucher_date"] < frm_s:
            a["prev"] += dr - cr
        else:
            a["in"] += dr
            a["out"] += cr
    if abs(opening) >= 0.5:
        a = agg.setdefault("(기초잔액)", {"name": "(기초잔액)", "prev": 0.0, "in": 0.0, "out": 0.0, "bal": 0.0})
        a["prev"] += opening
        a["bal"] += opening
    out = [v for v in agg.values() if any(abs(v[k]) >= 0.5 for k in ("prev", "in", "out", "bal"))]
    out.sort(key=lambda x: (x["name"].startswith("("), -abs(x["bal"])))
    return {"ok": True, "branches": out, "codes": codes, "known": sorted(known)}


def action_fx(qs):
    """외화보통예금 통화별 잔액: 등록한 기준 잔액 + 전표 적요(USD n * 환율) 자동 반영. ?from=&to="""
    to = parse_date(qs.get("to", [""])[0], "to")
    frm = parse_date(qs.get("from", [""])[0] or to.isoformat(), "from")
    accts, anchors, rates_all = _par(
        lambda: rest_request("GET", "ledger_accounts?select=account_code,account_name&is_cash=eq.true") or [],
        lambda: rest_request("GET", "ledger_fx_anchor?select=as_of_date,currency,fx_amount,krw_amount&order=as_of_date.desc,currency.asc") or [],
        lambda: rest_request("GET", f"ledger_fx_rate?select=rate_date,currency,rate&rate_date=lte.{to.isoformat()}&order=rate_date.desc") or [])
    codes = [a["account_code"] for a in accts if "외화" in (a.get("account_name") or "")] or ["10600"]
    rates = {}
    for r in rates_all:
        rates.setdefault(r["currency"], {"date": r["rate_date"], "rate": num(r["rate"])})
    if not anchors:
        return {"ok": True, "anchored": False, "codes": codes, "rates": rates}
    adate = anchors[0]["as_of_date"]
    cur_anchor = [a for a in anchors if a["as_of_date"] == adate]
    ad = datetime.date.fromisoformat(adate)
    lo = min(ad, frm - datetime.timedelta(days=1))
    hi = max(ad, to)
    inlist = ",".join(codes)
    vs = _fetch_all(f"ledger_vouchers?select=voucher_date,voucher_no,debit,credit,summary&account_code=in.({inlist})"
                    f"&committed=eq.true&voucher_date=gt.{lo.isoformat()}&voucher_date=lte.{hi.isoformat()}&order=voucher_date.asc,id.asc")
    move = []  # (date, cur, fx_signed, krw_signed)
    untagged = []
    for v in vs:
        dr, cr = num(v["debit"]), num(v["credit"])
        krw = dr - cr
        p = parse_fx(v.get("summary"))
        if p:
            cur, fx, _rate = p
            move.append((v["voucher_date"], cur, fx if dr > 0 else -fx, krw))
        else:
            move.append((v["voucher_date"], "?", 0.0, krw))
            if len(untagged) < 40:
                untagged.append({"date": v["voucher_date"], "no": v["voucher_no"], "krw": krw, "summary": v.get("summary") or ""})
    base = {a["currency"]: [num(a["fx_amount"]), num(a["krw_amount"])] for a in cur_anchor}

    def balance(x):
        xs = x.isoformat()
        b = {k: list(v) for k, v in base.items()}
        for d, cur, fx, krw in move:
            if x >= ad and adate < d <= xs:
                t = b.setdefault(cur, [0.0, 0.0]); t[0] += fx; t[1] += krw
            elif x < ad and xs < d <= adate:
                t = b.setdefault(cur, [0.0, 0.0]); t[0] -= fx; t[1] -= krw
        return b

    prev_b, end_b = balance(frm - datetime.timedelta(days=1)), balance(to)
    flow = {}
    for d, cur, fx, krw in move:
        if frm.isoformat() <= d <= to.isoformat():
            f = flow.setdefault(cur, {"in_fx": 0.0, "in_krw": 0.0, "out_fx": 0.0, "out_krw": 0.0})
            if krw >= 0 and fx >= 0:
                f["in_fx"] += fx; f["in_krw"] += krw
            else:
                f["out_fx"] += abs(fx); f["out_krw"] += abs(krw)
    cur_list = sorted(set(end_b) | set(prev_b) | set(flow))
    rows = []
    for c in cur_list:
        f = flow.get(c, {})
        rows.append({
            "currency": c,
            "prev_fx": prev_b.get(c, [0, 0])[0], "prev_krw": prev_b.get(c, [0, 0])[1],
            "in_fx": f.get("in_fx", 0.0), "in_krw": f.get("in_krw", 0.0),
            "out_fx": f.get("out_fx", 0.0), "out_krw": f.get("out_krw", 0.0),
            "bal_fx": end_b.get(c, [0, 0])[0], "bal_krw": end_b.get(c, [0, 0])[1],
        })
    return {"ok": True, "anchored": True, "anchor_date": adate, "anchors": cur_anchor, "rows": rows,
            "rates": rates, "untagged": untagged, "codes": codes}


def post_fx_anchor_replace(body):
    d = parse_date(body.get("as_of_date"), "as_of_date")
    rows = body.get("rows")
    if not isinstance(rows, list) or not rows:
        raise BadRequest("통화별 잔액을 한 줄 이상 입력해 주세요.")
    payload = []
    for i, r in enumerate(rows):
        cur = str(r.get("currency") or "").strip().upper()
        if not re.match(r"^[A-Z]{3}$", cur):
            raise BadRequest(f"{i + 1}번째 줄: 통화 코드(USD, JPY 등 3글자)를 입력해 주세요.")
        payload.append({"as_of_date": d.isoformat(), "account_code": "10600", "currency": cur,
                        "fx_amount": num(r.get("fx_amount")), "krw_amount": round(num(r.get("krw_amount")), 2)})
    rest_request("DELETE", f"ledger_fx_anchor?as_of_date=eq.{d.isoformat()}", prefer="return=minimal")
    rest_request("POST", "ledger_fx_anchor", body=payload, prefer="return=minimal")
    return {"ok": True, "rows": len(payload)}


def post_fx_rate_save(body):
    d = parse_date(body.get("rate_date"), "rate_date")
    rates = body.get("rates")
    if not isinstance(rates, list) or not rates:
        raise BadRequest("저장할 환율이 없습니다.")
    payload = []
    for r in rates:
        cur = str(r.get("currency") or "").strip().upper()
        rate = num(r.get("rate"))
        if not re.match(r"^[A-Z]{3}$", cur) or rate <= 0:
            raise BadRequest("통화 또는 환율 값이 올바르지 않습니다.")
        payload.append({"rate_date": d.isoformat(), "currency": cur, "rate": rate})
    rest_request("POST", "ledger_fx_rate?on_conflict=rate_date,currency", body=payload,
                 prefer="resolution=merge-duplicates,return=minimal")
    return {"ok": True, "rows": len(payload)}


def _liquid_codes(include_stf):
    accts = rest_request("GET", "ledger_accounts?select=account_code,account_name&is_cash=eq.true") or []
    out = []
    for a in accts:
        nm = a.get("account_name") or ""
        if "미수" in nm:
            continue
        if "단기금융" in nm and not include_stf:
            continue
        out.append(a["account_code"])
    return out


def action_cash_counter(qs):
    """현금·예금(유동) 유입·유출 원인: 기간(base 다음날 ~ date)의 상대계정별 월별 합계 + 상대계정·거래처별 합계"""
    day = parse_date(qs.get("date", [""])[0] or datetime.date.today().isoformat(), "date")
    base = parse_date(qs.get("base", [""])[0], "base")
    if base >= day:
        raise BadRequest("비교일은 기준일보다 앞서야 합니다.")
    if (day - base).days > 1100:
        raise BadRequest("비교 기간은 최대 3년까지입니다.")
    stf = qs.get("stf", ["0"])[0] == "1"
    codes = _liquid_codes(stf)
    start = (base + datetime.timedelta(days=1)).isoformat()
    args = {"p_from": start, "p_to": day.isoformat(), "p_codes": ",".join(codes)}
    months = rpc("ledger_cash_counter", dict(args, p_by="month"))
    partners = rpc("ledger_cash_counter", dict(args, p_by="partner"))
    def clean(rows):
        return [{"ym": r.get("ym"), "code": r.get("counter_code") or "", "name": r.get("counter_name") or "", "dir": r["dir"],
                 "partner": r.get("partner_name"), "amount": num(r["amount"]), "cnt": int(r.get("cnt") or 0),
                 "transfer": bool(r.get("is_transfer"))} for r in rows]
    return {"ok": True, "codes": codes, "stf": stf, "months": clean(months), "partners": clean(partners)}


def action_fxrate(qs):
    """한국수출입은행 환율(매매기준율) 자동 조회. 환경변수 KOREAEXIM_API_KEY가 없거나 실패하면 available=false (수동 입력으로 대체)."""
    day = parse_date(qs.get("date", [""])[0] or datetime.date.today().isoformat(), "date")
    key = os.environ.get("KOREAEXIM_API_KEY", "").strip()
    if not key:
        return {"ok": True, "available": False, "message": "환율 자동 조회용 인증키(KOREAEXIM_API_KEY)가 등록되지 않았습니다. 환율을 직접 입력해 주세요."}
    for back in range(0, 8):   # 주말·공휴일·오전 11시 이전에는 자료가 없어 직전 영업일로 거슬러 올라감
        d = day - datetime.timedelta(days=back)
        url = ("https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON?authkey="
               + urllib.parse.quote(key) + "&searchdate=" + d.strftime("%Y%m%d") + "&data=AP01")
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "chwork"}), timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            return {"ok": True, "available": False, "message": f"환율 조회에 실패했습니다({type(exc).__name__}). 환율을 직접 입력해 주세요."}
        if not isinstance(data, list) or not data:
            continue
        if data[0].get("result") not in (None, 1, "1"):
            code = str(data[0].get("result"))
            msg = {"3": "인증키가 올바르지 않거나 만료되었습니다.", "4": "일일 조회 한도를 넘었습니다."}.get(code, "환율 조회 결과가 올바르지 않습니다.")
            return {"ok": True, "available": False, "message": msg + " 환율을 직접 입력해 주세요."}
        rates = {}
        for it in data:
            unit = str(it.get("cur_unit") or "")
            m = re.match(r"^([A-Z]{3})(?:\((\d+)\))?$", unit)
            if not m:
                continue
            try:
                val = float(str(it.get("deal_bas_r") or "").replace(",", ""))
            except ValueError:
                continue
            if val > 0:
                rates[m.group(1)] = val / (int(m.group(2)) if m.group(2) else 1)
        if rates:
            return {"ok": True, "available": True, "date": d.isoformat(), "requested": day.isoformat(), "rates": rates,
                    "source": "한국수출입은행 매매기준율"}
    return {"ok": True, "available": False, "message": "최근 영업일 환율 자료를 찾지 못했습니다. 환율을 직접 입력해 주세요."}


def action_daily(qs):
    date_to = parse_date(qs.get("to", [""])[0], "to")
    date_from = parse_date(qs.get("from", [""])[0], "from")
    if date_from > date_to:
        raise BadRequest("시작일이 종료일보다 늦습니다.")
    if (date_to - date_from).days + 1 > MAX_DAILY_DAYS:
        raise BadRequest(f"자금일보는 한 번에 최대 {MAX_DAILY_DAYS}일까지 조회할 수 있습니다.")
    accounts, days = build_daily(date_from, date_to)
    return {"ok": True, "accounts": accounts, "days": days}


def action_lines(qs):
    date_to = parse_date(qs.get("to", [""])[0], "to")
    date_from = parse_date(qs.get("from", [""])[0], "from")
    args = {"p_from": date_from.isoformat(), "p_to": date_to.isoformat(), "p_limit": 1000}
    try:
        rows = rpc("ledger_cash_lines_all", args)   # 139: 카드·수수료 등 차액 줄 포함, 위 카드와 같은 기준
    except Exception:
        rows = rpc("ledger_cash_lines", args)
    return {"ok": True, "lines": rows, "truncated": len(rows) >= 1000}


def action_tb(qs):
    day = parse_date(qs.get("to", [""])[0], "to")
    rows = rpc("ledger_trial_balance", {"p_to": day.isoformat(), "p_cash_only": False})
    return {"ok": True, "to": day.isoformat(), "rows": rows, "truncated": len(rows) >= 1000}


def action_accounts():
    rows = rest_request("GET", "ledger_accounts?select=*&order=account_code.asc&limit=1000") or []
    return {"ok": True, "accounts": rows}


# ───────────────────────── 쓰기 ─────────────────────────
def post_upload_start(body):
    name = str(body.get("file_name") or "")[:200]
    rows = rest_request(
        "POST", "ledger_uploads",
        body={"kind": "voucher", "file_name": name, "status": "pending"},
        prefer="return=representation",
    )
    return {"ok": True, "upload_id": rows[0]["id"]}


def post_upload_chunk(body):
    upload_id = body.get("upload_id")
    rows = body.get("rows")
    if not upload_id or not isinstance(rows, list) or not rows:
        raise BadRequest("upload_id와 rows가 필요합니다.")
    if len(rows) > 3000:
        raise BadRequest("한 번에 3000행까지만 보낼 수 있습니다.")
    cleaned = [clean_voucher_row(r, i) for i, r in enumerate(rows)]
    for c in cleaned:
        c["upload_id"] = upload_id
        c["committed"] = False
    rest_request("POST", "ledger_vouchers", body=cleaned, prefer="return=minimal")
    seed_accounts(cleaned)
    return {"ok": True, "inserted": len(cleaned)}


def post_api_import(body):
    """API로 가져온 전표를 엑셀 업로드와 같은 '미확정' 상태로 저장한다. 확정은 upload_commit."""
    date_from = parse_date(str(body.get("date_from") or ""), "시작일")
    date_to = parse_date(str(body.get("date_to") or ""), "종료일")
    if date_from > date_to:
        raise BadRequest("시작일이 종료일보다 늦습니다.")
    if (date_to - date_from).days > 366:
        raise BadRequest("한 번에 최대 1년까지 가져올 수 있습니다.")
    rows = fetch_douzone_vouchers(date_from, date_to)
    if not rows:
        raise BadRequest("해당 기간에 가져온 전표가 없습니다.")
    cleaned = [clean_voucher_row(r, i) for i, r in enumerate(rows)]
    up = rest_request(
        "POST", "ledger_uploads",
        body={"kind": "voucher", "source": "api", "status": "pending",
              "file_name": f"더존API {date_from.isoformat()}~{date_to.isoformat()}"},
        prefer="return=representation",
    )
    upload_id = up[0]["id"]
    try:
        for c in cleaned:
            c["upload_id"] = upload_id
            c["committed"] = False
        for i in range(0, len(cleaned), 1500):
            rest_request("POST", "ledger_vouchers", body=cleaned[i:i + 1500], prefer="return=minimal")
        seed_accounts(cleaned)
    except Exception:
        rest_request("DELETE", f"ledger_uploads?id=eq.{upload_id}", prefer="return=minimal")
        raise
    debit = sum(c["debit"] for c in cleaned)
    credit = sum(c["credit"] for c in cleaned)
    per = {}
    for c in cleaned:
        k = (c["voucher_date"], c["voucher_no"])
        per[k] = per.get(k, 0.0) + c["debit"] - c["credit"]
    dates = [c["voucher_date"] for c in cleaned]
    return {
        "ok": True, "upload_id": upload_id,
        "stats": {
            "count": len(cleaned), "debit": debit, "credit": credit,
            "date_from": min(dates), "date_to": max(dates),
            "unbalanced": sum(1 for v in per.values() if abs(v) >= 1),
        },
    }


def post_upload_commit(body):
    upload_id = body.get("upload_id")
    if not upload_id:
        raise BadRequest("upload_id가 필요합니다.")
    result = rest_request("POST", "rpc/ledger_commit_upload", body={"p_upload_id": upload_id})
    return {"ok": True, "result": result}


def post_upload_cancel(body):
    upload_id = body.get("upload_id")
    if not upload_id:
        raise BadRequest("upload_id가 필요합니다.")
    rest_request(
        "DELETE", f"ledger_uploads?id=eq.{urllib.parse.quote(str(upload_id))}&status=eq.pending",
        prefer="return=minimal",
    )
    return {"ok": True}


def post_opening_replace(body):
    as_of = parse_date(str(body.get("as_of_date") or ""), "기준일")
    rows = body.get("rows")
    if not isinstance(rows, list) or not rows:
        raise BadRequest("기초잔액 행이 없습니다.")
    merged = {}
    for i, r in enumerate(rows):
        code = str(r.get("account_code") or "").strip()
        if not code:
            raise BadRequest(f"{i + 1}번째 행: 계정코드가 비어 있습니다.")
        m = merged.setdefault(code, {"account_code": code[:40], "account_name": None, "balance": 0.0})
        m["balance"] += num(r.get("balance"))
        if r.get("account_name"):
            m["account_name"] = str(r["account_name"]).strip()[:200]
    up = rest_request(
        "POST", "ledger_uploads",
        body={"kind": "opening", "file_name": str(body.get("file_name") or "")[:200],
              "status": "committed", "date_from": as_of.isoformat(), "date_to": as_of.isoformat(),
              "row_count": len(merged)},
        prefer="return=representation",
    )
    uid = up[0]["id"]
    rest_request("DELETE", f"ledger_opening?as_of_date=eq.{as_of.isoformat()}", prefer="return=minimal")
    payload = []
    for m in merged.values():
        m["balance"] = round(m["balance"], 2)
        m["as_of_date"] = as_of.isoformat()
        m["upload_id"] = uid
        payload.append(m)
    rest_request("POST", "ledger_opening", body=payload, prefer="return=minimal")
    seed_accounts(payload)
    return {"ok": True, "rows": len(payload), "as_of_date": as_of.isoformat()}


def post_partner_opening_replace(body):
    """더존 거래처원장(잔액)의 거래처별 기초잔액 저장. 같은 기준일은 통째로 교체."""
    as_of = parse_date(str(body.get("as_of_date") or ""), "기준일")
    rows = body.get("rows")
    if not isinstance(rows, list) or not rows:
        raise BadRequest("거래처별 기초잔액 행이 없습니다.")
    merged = {}
    for i, r in enumerate(rows):
        code = str(r.get("account_code") or "").strip()
        if not code:
            raise BadRequest(f"{i + 1}번째 행: 계정코드가 비어 있습니다.")
        pcode = str(r.get("partner_code") or "").strip()[:60]
        m = merged.setdefault((code[:40], pcode), {
            "account_code": code[:40], "account_name": None,
            "partner_code": pcode, "partner_name": None, "balance": 0.0})
        m["balance"] += num(r.get("balance"))
        if r.get("account_name"):
            m["account_name"] = str(r["account_name"]).strip()[:200]
        if r.get("partner_name"):
            m["partner_name"] = str(r["partner_name"]).strip()[:200]
    up = rest_request(
        "POST", "ledger_uploads",
        body={"kind": "opening", "file_name": str(body.get("file_name") or "")[:200] + " (거래처별)",
              "status": "committed", "date_from": as_of.isoformat(), "date_to": as_of.isoformat(),
              "row_count": len(merged)},
        prefer="return=representation",
    )
    uid = up[0]["id"]
    rest_request("DELETE", f"ledger_partner_opening?as_of_date=eq.{as_of.isoformat()}", prefer="return=minimal")
    payload = []
    for m in merged.values():
        m["balance"] = round(m["balance"], 2)
        m["as_of_date"] = as_of.isoformat()
        m["upload_id"] = uid
        payload.append(m)
    for i in range(0, len(payload), 1500):
        rest_request("POST", "ledger_partner_opening", body=payload[i:i + 1500], prefer="return=minimal")
    return {"ok": True, "rows": len(payload), "as_of_date": as_of.isoformat()}


def action_pl(qs):
    """손익 자료 조회. ?kind=monthly|annual&year=2025 -> 행(과목)별로 기간 금액을 묶어서 반환"""
    kind = qs.get("kind", [""])[0]
    if kind not in ("monthly", "annual"):
        raise BadRequest("kind는 monthly 또는 annual 이어야 합니다.")
    try:
        year = int(qs.get("year", [""])[0])
    except ValueError:
        raise BadRequest("year 값이 올바르지 않습니다.")
    lines, offset = [], 0
    while offset < 5000:  # Supabase는 한 번에 1000행까지만 돌려줌
        part = rest_request(
            "GET",
            f"ledger_pl_lines?select=row_no,label,indent,period_no,amount&kind=eq.{kind}&fiscal_year=eq.{year}"
            f"&order=row_no.asc,period_no.asc&limit=1000&offset={offset}") or []
        lines += part
        if len(part) < 1000:
            break
        offset += 1000
    rows, index = [], {}
    for ln in lines:
        r = index.get(ln["row_no"])
        if r is None:
            r = {"row_no": ln["row_no"], "label": ln["label"], "indent": ln["indent"], "amounts": {}}
            index[ln["row_no"]] = r
            rows.append(r)
        r["amounts"][str(ln["period_no"])] = num(ln["amount"])
    return {"ok": True, "kind": kind, "year": year, "rows": rows}


def action_plm(qs):
    """전표로 계산한 월별 손익(계정별). ?year=2026"""
    try:
        year = int(qs.get("year", [""])[0])
    except ValueError:
        raise BadRequest("year 값이 올바르지 않습니다.")
    if not 2000 <= year <= 2100:
        raise BadRequest("year 값이 올바르지 않습니다.")
    rows = rpc("ledger_pl_monthly", {"p_year": year})
    return {"ok": True, "year": year, "rows": rows, "truncated": len(rows) >= 1000}


def post_pl_replace(body):
    """손익 자료 저장. lines: [{fiscal_year, period_no, row_no, label, indent, amount}]
    같은 (kind, fiscal_year)는 통째로 교체한다."""
    kind = body.get("kind")
    if kind not in ("monthly", "annual"):
        raise BadRequest("kind는 monthly 또는 annual 이어야 합니다.")
    lines = body.get("lines")
    if not isinstance(lines, list) or not lines:
        raise BadRequest("저장할 손익 행이 없습니다.")
    payload, years = [], set()
    for i, ln in enumerate(lines):
        try:
            fy, pn, rn = int(ln.get("fiscal_year")), int(ln.get("period_no", 0)), int(ln.get("row_no"))
        except (TypeError, ValueError):
            raise BadRequest(f"{i + 1}번째 행: 연도/기간/행번호가 올바르지 않습니다.")
        label = str(ln.get("label") or "").strip()[:200]
        if not label:
            raise BadRequest(f"{i + 1}번째 행: 과목명이 비어 있습니다.")
        if not 0 <= pn <= 12 or (kind == "annual" and pn != 0):
            raise BadRequest(f"{i + 1}번째 행: 기간 값이 올바르지 않습니다.")
        years.add(fy)
        payload.append({"kind": kind, "fiscal_year": fy, "period_no": pn, "row_no": rn,
                        "label": label, "indent": max(int(ln.get("indent") or 0), 0),
                        "amount": round(num(ln.get("amount")), 2)})
    for fy in sorted(years):
        rest_request("DELETE", f"ledger_pl_lines?kind=eq.{kind}&fiscal_year=eq.{fy}", prefer="return=minimal")
    for i in range(0, len(payload), 1500):
        rest_request("POST", "ledger_pl_lines", body=payload[i:i + 1500], prefer="return=minimal")
    return {"ok": True, "lines": len(payload), "years": sorted(years)}


def action_opening(qs):
    """기초잔액 조회(거래처원장 업로드 시 시산표 기초와 대조용). ?as_of=YYYY-MM-DD"""
    as_of = parse_date(qs.get("as_of", [""])[0], "기준일")
    rows = rest_request(
        "GET", f"ledger_opening?select=account_code,account_name,balance&as_of_date=eq.{as_of.isoformat()}&limit=1000"
    ) or []
    return {"ok": True, "rows": rows}


def post_accounts_save(body):
    accounts = body.get("accounts")
    if not isinstance(accounts, list) or not accounts:
        raise BadRequest("저장할 계정이 없습니다.")
    types = {"asset", "liability", "equity", "revenue", "expense"}
    payload = []
    for a in accounts:
        code = str(a.get("account_code") or "").strip()
        if not code:
            continue
        t = a.get("acct_type")
        if t not in types:
            raise BadRequest(f"계정 {code}: 분류 값이 올바르지 않습니다.")
        payload.append({
            "account_code": code,
            "account_name": str(a.get("account_name") or "")[:200],
            "acct_type": t,
            "is_cash": bool(a.get("is_cash")),
        })
    rest_request(
        "POST", "ledger_accounts?on_conflict=account_code", body=payload,
        prefer="resolution=merge-duplicates,return=minimal",
    )
    return {"ok": True, "saved": len(payload)}


POST_ACTIONS = {
    "upload_start": post_upload_start,
    "upload_chunk": post_upload_chunk,
    "upload_commit": post_upload_commit,
    "upload_cancel": post_upload_cancel,
    "api_import": post_api_import,
    "opening_replace": post_opening_replace,
    "partner_opening_replace": post_partner_opening_replace,
    "pl_replace": post_pl_replace,
    "fx_anchor_replace": post_fx_anchor_replace,
    "fx_rate_save": post_fx_rate_save,
    "accounts_save": post_accounts_save,
}


# ═══════════════════════════════════════════════════════════════
# 지사별 손익 (bpl_*)  — 월결산 > 지사별 손익
#   매출·차량·급여·수금(카드) 자료는 파일 업로드, 임차료·카드수수료 총액은 전표(ledger_vouchers)에서 계산
#   분류(지사/공통)는 조회할 때 설정값으로 계산하므로, 규칙을 고치면 이미 저장된 달에도 바로 반영됨
# ═══════════════════════════════════════════════════════════════
BPL_BRANCHES = ("본사", "강서", "강북", "영남")
BPL_DEFAULTS = {
    # 부서/직위에 이 글자가 들어 있으면 공통 (급여·차량 공통)
    "common_depts": ["대표이사", "마케팅", "수출", "기획", "관리부", "영업총괄", "기술"],
    # (예전 설정 호환용, 사용 안 함)
    "hq_depts": ["자재"],
    # 본사 소속은 부서에 이 글자가 있는 직원만 본사, 나머지(총무·경리 등)는 공통
    "hq_keep_depts": ["영업", "자재"],
    # 지사 표기 → 손익 구분 (수금 파일 고객명 끝 [지사], 직원 지사, 차량명 끝 -지사)
    "tag_map": {"본사": "본사", "동부": "본사", "강남": "본사", "강서": "강서", "부천": "강서",
                "강북": "강북", "일산": "강북", "영남": "영남"},
    # 지사 표기가 없는 수금 건은 담당자로 구분
    "mgr_map": {"곽명섭": "본사", "김영찬": "본사", "김성오": "강서", "장형민": "강서", "최재완": "강서",
                "안해민": "강북", "이지우": "강북", "천민호": "강북", "강승모": "영남", "김송섭": "영남"},
    "card_rates": {"국민": 2.08, "비씨": 2.19, "신한": 2.30, "삼성": 2.08, "외환": 2.07,
                   "롯데": 2.06, "현대": 2.01, "농협": 2.00},
    "bank_map": {"국민": "국민", "비씨카드": "비씨", "신한": "신한", "삼성카드": "삼성",
                 "농협중": "농협", "외환(구)": "외환"},
    # 금융기관이 비어 있는 카드 건은 가맹점번호로 카드사를 추정
    "merchant_map": {"9987944311": "롯데", "133555787": "현대"},
    "unknown_card_rate": 2.1,
    "rate_emp": 1.15,      # 고용보험 사업주분 % (고용안정·직능 0.25 + 실업급여 0.9)
    "rate_ind": 0.0,       # 산재보험 % (업종별 요율을 입력)
    "retire_div": 12,      # 퇴직급여 = (지급총액 − 상여) ÷ 12
    "emp_override": {},    # {직원명: 구분}  미매핑 직원을 직접 지정
    "headcount": {},       # {"2026-10": {"본사": 2}}  영업 인원 직접 지정
    "sales_depts": ["영업"],   # 1인당 계산에 쓰는 영업 인원: 부서에 이 글자가 있는 직원
    "notes": {},           # 비고란 {"m|2026-10": {"rent": "..."}}
}
BPL_YM_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _bpl_norm(s):
    return re.sub(r"\s+", "", str(s or ""))


def bpl_cfg():
    rows = rest_request("GET", "bpl_settings?select=value&key=eq.main") or []
    saved = rows[0]["value"] if rows and isinstance(rows[0].get("value"), dict) else {}
    cfg = json.loads(json.dumps(BPL_DEFAULTS))
    for k, v in saved.items():
        if k in cfg:
            cfg[k] = v
    return cfg


def bpl_tag_bucket(cfg, tag):
    t = _bpl_norm(tag)
    if not t:
        return None
    if t in cfg["tag_map"]:
        return cfg["tag_map"][t]
    if t in BPL_BRANCHES:
        return t
    for k, v in cfg["tag_map"].items():   # '강서지사', '본사(구리)'처럼 이름이 들어 있는 표기
        if _bpl_norm(k) and _bpl_norm(k) in t:
            return v
    return None


def _bpl_ov(cfg, name):
    """직원 직접 지정값 '강북' 또는 '강북,영업' → (구분, 영업 인원 여부)"""
    v = str((cfg.get("emp_override") or {}).get(name or "") or "")
    parts = [x.strip() for x in re.split(r"[,/·\s]+", v) if x.strip()]
    return (parts[0] if parts else None), ("영업" in parts[1:])


def bpl_emp_bucket(cfg, name, dept, position, branch):
    """직원 한 명의 손익 구분. 부서 규칙 → 지사 → 부서명 속 지사 순. 못 정하면 None(미매핑)"""
    ov = _bpl_ov(cfg, name)[0]
    if ov:
        return ov
    d, p, b = _bpl_norm(dept), _bpl_norm(position), _bpl_norm(branch)
    rb = bpl_tag_bucket(cfg, b)
    if rb and rb != "본사":
        return rb          # 강서·강북·영남 소속은 부서와 상관없이 그 지사 (공통 부서 규칙은 본사 소속에만 적용)
    for kw in cfg["common_depts"]:
        k = _bpl_norm(kw)
        if k and (k in d or k in p):
            return "공통"
    keep = [_bpl_norm(k) for k in cfg.get("hq_keep_depts", []) if _bpl_norm(k)]
    hq_dept = any(k in d for k in keep)
    if hq_dept and (b in ("", "본사") or "본사" in d):
        return "본사"
    r = bpl_tag_bucket(cfg, b)
    if r is None:
        for n in BPL_BRANCHES:
            if n in d:
                r = n
                break
    if r == "본사" and not hq_dept:
        return "공통"      # 본사 소속이라도 영업·자재가 아니면 공통
    return r


def bpl_vehicle_bucket(cfg, dept, car):
    d = _bpl_norm(dept)
    if d == "" or d.startswith("기타"):
        m = re.search(r"-\s*([^\-\s\]]+)\s*$", car or "")
        r = bpl_tag_bucket(cfg, m.group(1)) if m else None
        return r or "공통"
    return bpl_emp_bucket(cfg, "", dept, "", "") or "공통"


def bpl_sales_bucket(label):
    lab = str(label or "")
    if lab.startswith("기타:"):
        x = _bpl_norm(lab[3:])
        return x if x in BPL_BRANCHES else "공통"
    return lab if lab in BPL_BRANCHES else "공통"


def bpl_card_co(cfg, bank, merchant):
    co = cfg["bank_map"].get(_bpl_norm(bank))
    if not co and merchant:
        mm = {str(k).lstrip("0"): v for k, v in cfg["merchant_map"].items()}
        co = mm.get(str(merchant).strip().lstrip("0"))
    return co


def _bpl_year(qs):
    try:
        y = int(qs.get("year", [""])[0])
    except ValueError:
        raise BadRequest("year 값이 올바르지 않습니다.")
    if not 2000 <= y <= 2100:
        raise BadRequest("year 값이 올바르지 않습니다.")
    return y


def _bpl_add(d, key, **kv):
    a = d.setdefault(key, {})
    for k, v in kv.items():
        a[k] = a.get(k, 0.0) + v
    return a


def action_bp_settings(qs):
    return {"ok": True, "settings": bpl_cfg(), "defaults": BPL_DEFAULTS}


def action_bp_sales_prev(qs):
    """매출 올리기 검증용: 대상 월의 전월 저장분(누적 값). ?ym=2026-10"""
    ym = _bpl_ym(qs.get("ym", [""])[0])
    y, m = int(ym[:4]), int(ym[5:])
    if m == 1:
        return {"ok": True, "prev_ym": None, "lines": []}
    prev = f"{y}-{m - 1:02d}"
    rows = rest_request("GET", f"bpl_sales?select=line_label,cum_actual,cum_profit&ym=eq.{prev}&limit=1000") or []
    return {"ok": True, "prev_ym": prev, "lines": [
        {"label": r["line_label"], "cum_actual": num(r["cum_actual"]), "cum_profit": num(r["cum_profit"])} for r in rows]}


def action_bp_data(qs):
    year = _bpl_year(qs)
    cfg = bpl_cfg()
    ymr = f"ym=gte.{year}-01&ym=lte.{year}-12"
    out = {"ok": True, "year": year, "settings": cfg, "warnings": []}
    warn = out["warnings"]

    # 매출
    sales, lines = {}, {}
    for r in _fetch_all(f"bpl_sales?select=*&{ymr}&order=ym.asc,seq.asc"):
        b = bpl_sales_bucket(r["line_label"])
        a = _bpl_add(sales.setdefault(r["ym"], {}), b,
                     plan=num(r["plan"]), actual=num(r["actual"]), profit=num(r["profit"]),
                     cplan=num(r["cum_plan"]), cactual=num(r["cum_actual"]), cprofit=num(r["cum_profit"]))
        lines.setdefault(r["ym"], []).append({
            "label": r["line_label"], "bucket": b, "actual": num(r["actual"]), "profit": num(r["profit"]),
            "cactual": num(r["cum_actual"]), "cprofit": num(r["cum_profit"])})
    out["sales"], out["sales_lines"] = sales, lines

    # 급여 / 4대보험 / 퇴직급여 / 인원
    pay, pay_dept, unmapped, seen_un, roster, roster_sales = {}, {}, [], set(), {}, {}
    div = num(cfg.get("retire_div")) or 12
    rate_x = (num(cfg.get("rate_emp")) + num(cfg.get("rate_ind"))) / 100.0
    for r in _fetch_all(f"bpl_payroll?select=*&{ymr}&order=ym.asc,emp_no.asc"):
        b = bpl_emp_bucket(cfg, r["name"], r.get("dept"), r.get("position"), r.get("branch"))
        if b is None:
            b = "미매핑"
            if r["name"] not in seen_un:
                seen_un.add(r["name"])
                unmapped.append({"name": r["name"], "emp_no": r.get("emp_no"), "dept": r.get("dept"), "branch": r.get("branch")})
        gross, bonus = num(r["gross"]), num(r["bonus"])
        ins = num(r["health"]) + num(r["ltc"]) + num(r["pension"]) + gross * rate_x
        retire = max(gross - bonus, 0.0) / div
        is_sales = gross > 0 and b in BPL_BRANCHES and (_bpl_ov(cfg, r["name"])[1] or any(
            _bpl_norm(k) and _bpl_norm(k) in _bpl_norm(r.get("dept")) for k in cfg.get("sales_depts", [])))
        _bpl_add(pay.setdefault(r["ym"], {}), b, gross=gross, bonus=bonus, ins=ins, retire=retire,
                 n=1.0 if gross > 0 else 0.0, ns=1.0 if is_sales else 0.0)
        if is_sales:
            roster_sales.setdefault(r["ym"], {}).setdefault(b, []).append(r["name"])
        if gross > 0:
            roster.setdefault(r["ym"], {}).setdefault(b, []).append(r["name"])
        _bpl_add(pay_dept.setdefault(r["ym"], {}), (r.get("dept") or "(부서 없음)") + "|" + b, gross=gross)
    for ym, ov in (cfg.get("headcount") or {}).items():
        if ym in pay:
            for b, n in (ov or {}).items():
                pay[ym].setdefault(b, {})["ns_set"] = num(n)
    out["payroll"] = pay
    out["payroll_dept"] = {ym: [{"dept": k.split("|")[0], "bucket": k.split("|")[1], "gross": v["gross"]}
                                for k, v in d.items()] for ym, d in pay_dept.items()}
    out["unmapped"] = unmapped
    out["roster"] = roster
    out["roster_sales"] = roster_sales
    if unmapped:
        warn.append(f"급여에서 지사를 정하지 못한 직원이 {len(unmapped)}명 있습니다. (미매핑 열에 별도 표시)")
    if num(cfg.get("rate_ind")) == 0:
        warn.append("산재보험 요율이 0%로 되어 있어 4대보험에 산재 사업주분이 빠져 있습니다. 설정에서 요율을 입력하세요.")

    # 차량
    veh = {}
    for r in _fetch_all(f"bpl_vehicle?select=*&period_to=gte.{year}-01&period_to=lte.{year}-12&order=period_from.asc,seq.asc"):
        b = bpl_vehicle_bucket(cfg, r.get("dept"), r.get("car"))
        k = (r["period_from"], r["period_to"], b, r.get("dept") or "")
        a = veh.setdefault(k, {"from": k[0], "to": k[1], "bucket": b, "dept": k[3], "total": 0.0})
        a["total"] += num(r["total"])
    out["vehicle"] = list(veh.values())

    # 임차료 · 카드수수료 총액 (전표)
    rent, fee_total = {}, {}
    vq = (f"ledger_vouchers?select=voucher_date,account_code,debit,credit,summary&account_code=in.(81900,83100)"
          f"&committed=eq.true&voucher_date=gte.{year}-01-01&voucher_date=lte.{year}-12-31&order=voucher_date.asc,id.asc")
    unk_rent = 0.0
    for r in _fetch_all(vq):
        ym = r["voucher_date"][:7]
        amt = num(r["debit"]) - num(r["credit"])
        sm = r.get("summary") or ""
        if str(r["account_code"]) == "81900":
            m = re.match(r"\s*(본사|강서|강북|영남)\s*[.\s]", sm)
            b = m.group(1) if m else "공통"
            if not m:
                unk_rent += amt
            _bpl_add(rent.setdefault(ym, {}), b, amt=amt)
        elif re.search(r"카드.*수수료", sm):
            fee_total[ym] = fee_total.get(ym, 0.0) + amt
    out["rent"] = {ym: {b: v["amt"] for b, v in d.items()} for ym, d in rent.items()}
    core = set(sales) | set(pay)           # 매출·급여 자료가 올라온 달만 경고 대상
    miss = sorted(m for m in core if m not in rent)
    if miss:
        warn.append("건물임차료 전표가 없는 달: " + ", ".join(miss) + " (전표를 올리면 자동 반영됩니다)")
    if abs(unk_rent) >= 1:
        warn.append(f"건물임차료 중 적요에 지사(본사./강서./강북./영남.)가 없는 금액 {round(unk_rent):,}원은 공통으로 넣었습니다.")

    # 카드 수금 → 지사별 수수료 비중
    wts, unk_co, unk_b, unk_ids = {}, 0, 0, []
    for r in _fetch_all(f"bpl_card?select=receipt_no,ym,manager,customer,bank,merchant_no,amount&{ymr}&order=receipt_no.asc,line_no.asc"):
        m = re.search(r"\[([^\]]+)\]\s*$", r.get("customer") or "")
        b = bpl_tag_bucket(cfg, m.group(1)) if m else None
        b = b or cfg["mgr_map"].get(_bpl_norm(r.get("manager"))) or "미매핑"
        if b == "미매핑":
            unk_b += 1
        co = bpl_card_co(cfg, r.get("bank"), r.get("merchant_no"))
        rate = cfg["card_rates"].get(co) if co else None
        if rate is None:
            unk_co += 1
            if len(unk_ids) < 3:
                unk_ids.append(f"{r.get('receipt_no')}(금융기관 '{r.get('bank') or '빈칸'}', 가맹점 {r.get('merchant_no') or '-'})")
            rate = num(cfg.get("unknown_card_rate"))
        _bpl_add(wts.setdefault(r["ym"], {}), b, w=num(r["amount"]) * rate / 100.0)
    card, card_meta = {}, {}
    for ym in sorted(set(wts) | set(fee_total)):
        w = {b: v["w"] for b, v in wts.get(ym, {}).items()}
        est = sum(w.values())
        led = fee_total.get(ym)
        total = led if led is not None else est
        meta = {"ledger": led, "estimate": est, "source": "ledger" if led is not None else "estimate"}
        if est > 0:
            card[ym] = {b: total * v / est for b, v in w.items()}
        else:
            card[ym] = {"공통": total}
            if total and ym in core:
                warn.append(f"{ym} 카드수수료 {round(total):,}원은 카드수금 자료가 없어 공통으로 넣었습니다.")
        card_meta[ym] = meta
    out["card"], out["card_meta"] = card, card_meta
    if unk_co:
        warn.append(f"카드수금 {unk_co}건은 카드사를 알 수 없어 기본 수수료율({cfg['unknown_card_rate']}%)을 적용했습니다. 예: " + ", ".join(unk_ids))
    if unk_b:
        warn.append(f"카드수금 {unk_b}건은 지사를 알 수 없어 미매핑으로 표시했습니다.")
    for ym, m in card_meta.items():
        if m["source"] == "estimate" and ym in core:
            warn.append(f"{ym} 카드수수료는 전표가 없어 수금×수수료율로 추정한 값입니다.")
    return out


def _bpl_replace(table, flt, rows, chunk=400):
    rest_request("DELETE", f"{table}?{flt}", prefer="return=minimal")
    for i in range(0, len(rows), chunk):
        rest_request("POST", table, body=rows[i:i + chunk], prefer="return=minimal")


def _bpl_ym(v, label="ym"):
    v = str(v or "")
    if not BPL_YM_RE.match(v):
        raise BadRequest(f"{label} 값이 올바르지 않습니다. (예: 2026-10)")
    return v


def post_bp_settings_save(body):
    s = body.get("settings")
    if not isinstance(s, dict):
        raise BadRequest("settings 값이 없습니다.")
    clean = {k: s[k] for k in BPL_DEFAULTS if k in s}
    rest_request("POST", "bpl_settings?on_conflict=key",
                 body=[{"key": "main", "value": clean, "updated_at": datetime.datetime.utcnow().isoformat() + "Z"}],
                 prefer="resolution=merge-duplicates,return=minimal")
    return {"ok": True}


def post_bp_sales_save(body):
    ym = _bpl_ym(body.get("ym"))
    lines = body.get("lines") or []
    if not lines:
        raise BadRequest("저장할 매출 줄이 없습니다.")
    rows, seen = [], set()
    for i, ln in enumerate(lines):
        lab = str(ln.get("label") or "").strip()
        if not lab or lab in seen:
            raise BadRequest(f"매출 줄 이름이 비었거나 중복입니다: {lab or '(빈칸)'}")
        seen.add(lab)
        rows.append({"ym": ym, "line_label": lab, "seq": i,
                     "plan": num(ln.get("plan")), "actual": num(ln.get("actual")), "profit": num(ln.get("profit")),
                     "cum_plan": num(ln.get("cum_plan")), "cum_actual": num(ln.get("cum_actual")),
                     "cum_profit": num(ln.get("cum_profit"))})
    _bpl_replace("bpl_sales", f"ym=eq.{ym}", rows)
    return {"ok": True, "ym": ym, "saved": len(rows)}


def post_bp_payroll_save(body):
    rows_in = body.get("rows") or []
    if not rows_in:
        raise BadRequest("저장할 급여 자료가 없습니다.")
    yms = sorted({_bpl_ym(r.get("ym")) for r in rows_in})
    emps = rest_request("GET", "employees?select=name,branch,department,position,status&limit=1000") or []
    by_name = {}
    for e in emps:   # 같은 이름이면 재직자 우선
        cur = by_name.get(e["name"])
        if cur is None or (cur.get("status") != "재직" and e.get("status") == "재직"):
            by_name[e["name"]] = e
    snap = {}
    for r in _fetch_all(f"bpl_payroll?select=ym,emp_no,name,dept,position,branch&ym=in.({','.join(yms)})&order=ym.asc"):
        snap[(r["ym"], r["emp_no"], r["name"])] = r
    out, unmatched, seen = [], set(), set()
    for r in rows_in:
        name = str(r.get("name") or "").strip()
        emp_no = str(r.get("emp_no") or "").strip()
        if not name:
            continue
        key = (r["ym"], emp_no, name)
        if key in seen:
            continue
        seen.add(key)
        old = snap.get(key)
        if old:   # 이미 저장된 달은 그때의 부서/지사를 유지
            dept, pos, br = old.get("dept"), old.get("position"), old.get("branch")
        else:
            e = by_name.get(name)
            if e is None:
                unmatched.add(name)
            dept, pos, br = (e.get("department"), e.get("position"), e.get("branch")) if e else (None, None, None)
        out.append({"ym": r["ym"], "emp_no": emp_no, "name": name, "dept": dept, "position": pos, "branch": br,
                    "gross": num(r.get("gross")), "bonus": num(r.get("bonus")), "health": num(r.get("health")),
                    "ltc": num(r.get("ltc")), "pension": num(r.get("pension")), "employment": num(r.get("employment"))})
    _bpl_replace("bpl_payroll", f"ym=in.({','.join(yms)})", out)
    return {"ok": True, "months": yms, "saved": len(out), "unmatched": sorted(unmatched)}


def post_bp_vehicle_save(body):
    pf = _bpl_ym(body.get("period_from"), "period_from")
    pt = _bpl_ym(body.get("period_to"), "period_to")
    if pf > pt:
        raise BadRequest("시작월이 끝월보다 늦습니다.")
    lines = body.get("lines") or []
    if not lines:
        raise BadRequest("저장할 차량 줄이 없습니다.")
    keys = ("fuel", "repair", "toll", "tax", "depr", "insurance", "rent", "total")
    rows = []
    for i, ln in enumerate(lines):
        rows.append({"period_from": pf, "period_to": pt, "seq": i, "dept": ln.get("dept"), "car": ln.get("car"),
                     "driver": ln.get("driver"), "note": ln.get("note"), **{k: num(ln.get(k)) for k in keys}})
    gt = body.get("grand_total")
    if gt is not None and abs(sum(r["total"] for r in rows) - num(gt)) > 2:
        raise BadRequest("차량별 총계의 합이 파일의 총계와 다릅니다. 파일을 확인해 주세요.")
    for e in _fetch_all("bpl_vehicle?select=period_from,period_to&order=period_from.asc,period_to.asc,seq.asc"):
        same = e["period_from"] == pf and e["period_to"] == pt
        if not same and e["period_from"] <= pt and pf <= e["period_to"]:
            raise BadRequest(f"이미 저장된 {e['period_from']}~{e['period_to']} 자료와 기간이 겹칩니다. "
                             "같은 기간이면 그대로 다시 올리고, 다르면 겹치는 자료를 먼저 확인해 주세요.")
    _bpl_replace("bpl_vehicle", f"period_from=eq.{pf}&period_to=eq.{pt}", rows)
    return {"ok": True, "period_from": pf, "period_to": pt, "saved": len(rows)}


def post_bp_card_save(body):
    rows_in = body.get("rows") or []
    if not rows_in:
        raise BadRequest("저장할 카드수금 자료가 없습니다.")
    rows, seen = [], set()
    for r in rows_in:
        no = str(r.get("receipt_no") or "").strip()
        ln = int(num(r.get("line_no")) or 1)
        d = str(r.get("pay_date") or "").replace("/", "-")[:10]
        if not no or (no, ln) in seen or not re.match(r"^\d{4}-\d{2}-\d{2}$", d):
            continue
        seen.add((no, ln))
        rows.append({"receipt_no": no, "line_no": ln, "pay_date": d, "ym": d[:7], "manager": r.get("manager"),
                     "customer": r.get("customer"), "bank": r.get("bank"),
                     "merchant_no": str(r.get("merchant_no") or "").strip(), "amount": num(r.get("amount"))})
    for i in range(0, len(rows), 400):
        rest_request("POST", "bpl_card?on_conflict=receipt_no,line_no", body=rows[i:i + 400],
                     prefer="resolution=merge-duplicates,return=minimal")
    return {"ok": True, "saved": len(rows), "months": sorted({r["ym"] for r in rows})}


POST_ACTIONS.update({
    "bp_settings_save": post_bp_settings_save,
    "bp_sales_save": post_bp_sales_save,
    "bp_payroll_save": post_bp_payroll_save,
    "bp_vehicle_save": post_bp_vehicle_save,
    "bp_card_save": post_bp_card_save,
})



class handler(BaseHTTPRequestHandler):

    def do_OPTIONS(self):
        self.send_response(200)
        for k, v in _cors_headers().items():
            self.send_header(k, v)
        self.end_headers()

    def do_GET(self):
        _q = parse_qs(urlparse(self.path).query)
        if _q.get("resource", [""])[0] == "ledger":
            return self._ledger_get(_q)
        try:
            qs = _q

            if qs.get("list", ["0"])[0] == "1":
                rows = rest_request(
                    "GET", "monthly_closing_reports?select=*&order=period_key.desc"
                ) or []
                return self._json(200, {"ok": True, "reports": rows})

            if qs.get("remarks", ["0"])[0] == "1":
                sys.path.insert(0, str(ROOT))
                from monthly_closing_builder import extract_all_remarks
                if not TEMPLATE_PATH.exists():
                    return self._json(500, {"ok": False, "message": "템플릿 파일을 찾을 수 없습니다."})
                base_remarks_by_sheet = extract_all_remarks(str(TEMPLATE_PATH))
                saved_map = _get_saved_remarks_map()
                for sheet_name, rows in base_remarks_by_sheet.items():
                    for r in rows:
                        if r["account_key"] in saved_map:
                            r["note"] = saved_map[r["account_key"]]
                special_note = saved_map.get("summary_special_note", "")
                return self._json(200, {
                    "ok": True,
                    "remarks_by_sheet": base_remarks_by_sheet,
                    "special_notes": {"summary_special_note": special_note},
                })

            period_key = qs.get("period_key", [None])[0]
            if period_key:
                rows = rest_request(
                    "GET", f"monthly_closing_reports?period_key=eq.{period_key}&select=*"
                ) or []
                if not rows:
                    return self._json(404, {"ok": False, "message": "해당 월의 저장된 보고서가 없습니다."})
                if qs.get("summary", ["0"])[0] == "1":
                    saved = _read_saved_summary(rows[0]["storage_path"])
                    return self._json(200, {
                        "ok": True,
                        "summary": saved,
                        "base_date": rows[0].get("base_date"),
                        "prepared_date": rows[0].get("prepared_date"),
                    })
                signed = storage_sign_url(rows[0]["storage_path"])
                if not signed:
                    return self._json(500, {"ok": False, "message": "다운로드 링크 생성 실패"})
                return self._json(200, {"ok": True, "url": signed, "file_name": rows[0]["file_name"]})

            return self._json(400, {"ok": False, "message": "list=1, remarks=1 또는 period_key 파라미터가 필요합니다."})
        except SupabaseError as e:
            return self._json(502, {"ok": False, "message": f"supabase_error: {e.body}"})
        except Exception as exc:
            return self._json(500, {"ok": False, "message": str(exc)})

    def do_POST(self):
        if parse_qs(urlparse(self.path).query).get("resource", [""])[0] == "ledger":
            return self._ledger_post()
        content_type = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)

        environ = {
            "REQUEST_METHOD": "POST",
            "CONTENT_TYPE": content_type,
            "CONTENT_LENGTH": str(length),
        }
        fs = cgi.FieldStorage(fp=io.BytesIO(body), environ=environ, keep_blank_values=True)

        def save_field(name):
            if name not in fs:
                return None
            item = fs[name]
            if not hasattr(item, "filename") or not item.filename:
                return None
            suffix = Path(item.filename).suffix or ".xlsx"
            tmp_path = TMP / f"{uuid.uuid4().hex}{suffix}"
            tmp_path.write_bytes(item.file.read())
            return tmp_path

        uploaded = {}
        for field_name, sheet_name in SHEET_FIELD_MAP.items():
            p = save_field(field_name)
            if p is not None:
                uploaded[sheet_name] = str(p)

        base_date_str = fs.getvalue("base_date")
        if not base_date_str:
            self._json(400, {"ok": False, "message": "기준일자는 필수입니다."})
            return
        try:
            base_date = datetime.date.fromisoformat(base_date_str)
        except ValueError:
            self._json(400, {"ok": False, "message": "기준일자 형식이 올바르지 않습니다 (YYYY-MM-DD)."})
            return

        prepared_date_str = fs.getvalue("prepared_date")
        prepared_date = None
        if prepared_date_str:
            try:
                prepared_date = datetime.date.fromisoformat(prepared_date_str)
            except ValueError:
                self._json(400, {"ok": False, "message": "작성일자 형식이 올바르지 않습니다 (YYYY-MM-DD)."})
                return

        mode = fs.getvalue("mode") or "preview"  # "preview" 또는 "finalize"

        # finalize일 때만 수정된 내역(비고)을 함께 전달받음: JSON 문자열
        # [{"account_key":..., "account_label":..., "note":...}, ...]
        remarks_list = None
        remarks_raw = fs.getvalue("remarks_json")
        if remarks_raw:
            try:
                remarks_list = json.loads(remarks_raw)
            except Exception:
                self._json(400, {"ok": False, "message": "remarks_json 형식이 올바르지 않습니다."})
                return

        special_note_text = fs.getvalue("summary_special_note")  # 요약 시트 "특이사항" 수기 입력란

        if not uploaded:
            self._json(400, {"ok": False, "message": "최소 1개 이상의 백데이터 파일을 업로드해주세요."})
            return

        if not TEMPLATE_PATH.exists():
            self._json(500, {"ok": False, "message": "월결산서 템플릿 파일을 찾을 수 없습니다."})
            return

        try:
            sys.path.insert(0, str(ROOT))
            from monthly_closing_builder import build_monthly_closing, compute_preview_summary, compute_full_report_summary

            # finalize 단계에서 사용자가 수정한 내역/특이사항을 먼저 DB에 저장해두고,
            # 그 값(=최신 내역)을 이번 생성에도 그대로 반영
            if mode == "finalize" and remarks_list:
                _save_remarks_map(remarks_list)
            if mode == "finalize" and special_note_text is not None:
                _save_remarks_map([{"account_key": "summary_special_note", "account_label": "특이사항", "note": special_note_text}])

            remarks_override = _get_saved_remarks_map()
            special_notes = {"summary_special_note": remarks_override.get("summary_special_note", "")}

            result_bytes = build_monthly_closing(
                str(TEMPLATE_PATH), uploaded, base_date, prepared_date, remarks_override, special_notes,
            )

            summary = {}
            full_summary = {"income": {}, "balance": {}, "trend": {}}
            if uploaded:
                summary = compute_preview_summary(uploaded)
                full_summary = compute_full_report_summary(uploaded)
        except Exception as exc:
            self._json(500, {"ok": False, "message": f"보고서 생성 실패: {exc}"})
            return

        filename = f"월결산서_{base_date.isoformat()}.xlsx"
        period_key = f"{base_date.year:04d}-{base_date.month:02d}"
        xlsx_b64 = base64.b64encode(result_bytes).decode()

        if mode == "preview":
            self._json(200, {
                "ok": True,
                "message": "미리보기 생성 완료",
                "xlsx_b64": xlsx_b64,
                "filename": filename,
                "period_key": period_key,
                "summary": summary,
                "full_summary": full_summary,
                "base_date": base_date.isoformat(),
                "prepared_date": (prepared_date or datetime.date.today()).isoformat(),
            })
            return

        # mode == "finalize" — 저장소에 업로드 + 목록에 등록(확정)
        # 같은 period_key(예: "2026-06")를 여러 번 재확정하면 매번 새 UUID로 파일이
        # 새로 생성되는데, DB 행은 upsert라 최신 파일 하나만 가리키게 되고 예전 파일들은
        # 스토리지에 그대로 남아 고아 파일로 쌓임 — 그래서 새로 올리기 전에 기존
        # storage_path를 먼저 확인해두고, 새 파일 저장이 끝난 뒤 예전 파일을 지움.
        old_storage_path = None
        try:
            existing_rows = rest_request(
                "GET", f"monthly_closing_reports?period_key=eq.{period_key}&select=storage_path"
            ) or []
            if existing_rows:
                old_storage_path = existing_rows[0].get("storage_path")
        except SupabaseError:
            old_storage_path = None

        save_warning = None
        try:
            storage_path = f"monthly_closing/{uuid.uuid4()}.xlsx"
            storage_upload(
                storage_path, result_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            rest_request(
                "POST", "monthly_closing_reports?on_conflict=period_key",
                body={
                    "period_key": period_key,
                    "base_date": base_date.isoformat(),
                    "prepared_date": (prepared_date or datetime.date.today()).isoformat(),
                    "file_name": filename,
                    "storage_path": storage_path,
                    "updated_at": datetime.datetime.utcnow().isoformat(),
                },
                prefer="resolution=merge-duplicates",
            )
            if old_storage_path and old_storage_path != storage_path:
                storage_delete(old_storage_path)
                try:
                    storage_delete(_summary_path(old_storage_path))
                except Exception:
                    pass
        except Exception as exc:
            save_warning = f"파일은 생성됐지만 목록 확정 저장에 실패했습니다: {exc}"

        # 보고서 인쇄용 요약(손익·재무상태·월별 추이)을 확정본과 함께 저장 → 나중에 목록에서 다시 인쇄할 수 있음
        if not save_warning:
            try:
                storage_upload(
                    _summary_path(storage_path),
                    json.dumps({
                        "full_summary": full_summary,
                        "base_date": base_date.isoformat(),
                        "prepared_date": (prepared_date or datetime.date.today()).isoformat(),
                    }, ensure_ascii=False).encode("utf-8"),
                    "application/json",
                )
            except Exception as exc:
                save_warning = f"확정은 됐지만 보고서 인쇄 자료 저장에 실패했습니다: {exc}"

        result = {
            "ok": True,
            "message": "확정 완료",
            "xlsx_b64": xlsx_b64,
            "filename": filename,
            "period_key": period_key,
            "summary": summary,
            "full_summary": full_summary,
            "base_date": base_date.isoformat(),
            "prepared_date": (prepared_date or datetime.date.today()).isoformat(),
        }
        if save_warning:
            result["save_warning"] = save_warning
        self._json(200, result)

    # ── 자금현황(전표): /api/ledger ──
    def _ledger_authorized(self):
        return check_password(self.headers.get("X-HR-Password", ""))

    def _ledger_fail(self, exc):
        if isinstance(exc, BadRequest):
            return self._json(400, {"ok": False, "message": str(exc)})
        if isinstance(exc, NotConfigured):
            return self._json(501, {"ok": False, "message": str(exc)})
        if isinstance(exc, SupabaseError):
            msg = exc.body
            if "source" in str(msg) and "ledger_uploads" in str(msg):
                msg = "DB에 128_ledger_upload_source.sql을 먼저 실행해 주세요."
            elif "ledger_cash_counter" in str(msg):
                msg = "DB에 135_ledger_cash_counter.sql을 먼저 실행해 주세요."
            elif "ledger_fx_anchor" in str(msg) or "ledger_fx_rate" in str(msg):
                msg = "DB에 134_ledger_fx.sql을 먼저 실행해 주세요."
            elif "bpl_" in str(msg) and ("does not exist" in str(msg) or "Could not find" in str(msg)):
                msg = "DB에 136_branch_pl.sql을 먼저 실행해 주세요."
            elif "ledger_pl_monthly" in str(msg):
                msg = "DB에 132_ledger_pl_monthly.sql을 먼저 실행해 주세요."
            elif "ledger_pl_lines" in str(msg):
                msg = "DB에 130_ledger_pl_lines.sql을 먼저 실행해 주세요."
            elif "ledger_partner_opening" in str(msg) or "ledger_cash_partner_balance" in str(msg) or "ledger_cash_daily_p" in str(msg):
                msg = "DB에 129_ledger_partner_cash.sql을 먼저 실행해 주세요."
            elif "ledger_" in str(msg) and ("does not exist" in str(msg) or "Could not find" in str(msg)):
                msg = "DB 테이블이 아직 없습니다. 127_ledger_core.sql을 Supabase에서 먼저 실행해 주세요."
            return self._json(502, {"ok": False, "message": f"supabase_error: {msg}"})
        return self._json(500, {"ok": False, "message": str(exc)})

    def _ledger_get(self, qs):
        try:
            if not self._ledger_authorized():
                return self._json(401, {"ok": False, "message": "인증이 필요합니다."})
            action = qs.get("action", [""])[0]
            fn = {
                "status": lambda: action_status(),
                "fund": lambda: action_fund(qs),
                "daily": lambda: action_daily(qs),
                "lines": lambda: action_lines(qs),
                "tb": lambda: action_tb(qs),
                "accounts": lambda: action_accounts(),
                "opening": lambda: action_opening(qs),
                "pl": lambda: action_pl(qs),
                "plm": lambda: action_plm(qs),
                "cashcmp": lambda: action_cash_compare(qs),
                "cashbranch": lambda: action_cash_branch(qs),
                "fx": lambda: action_fx(qs),
                "cashcounter": lambda: action_cash_counter(qs),
                "fxrate": lambda: action_fxrate(qs),
                "bp_data": lambda: action_bp_data(qs),
                "bp_sales_prev": lambda: action_bp_sales_prev(qs),
                "bp_settings": lambda: action_bp_settings(qs),
            }.get(action)
            if not fn:
                return self._json(400, {"ok": False, "message": "알 수 없는 action입니다."})
            return self._json(200, fn())
        except Exception as exc:
            return self._ledger_fail(exc)

    def _ledger_post(self):
        try:
            if not self._ledger_authorized():
                return self._json(401, {"ok": False, "message": "인증이 필요합니다."})
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length) if length else b""
            try:
                body = json.loads(raw.decode("utf-8")) if raw else {}
            except ValueError:
                raise BadRequest("JSON 형식이 올바르지 않습니다.")
            fn = POST_ACTIONS.get(body.get("action"))
            if not fn:
                raise BadRequest("알 수 없는 action입니다.")
            return self._json(200, fn(body))
        except Exception as exc:
            return self._ledger_fail(exc)

    def _json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        for k, v in _cors_headers().items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass
