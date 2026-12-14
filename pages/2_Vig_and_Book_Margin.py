"""Edge Lab bookmaker vig, overround, and estimated-hold dashboard."""

from __future__ import annotations

import hmac
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import pandas as pd
import streamlit as st


st.set_page_config(page_title="Edge Lab | Vig & Book Margin", layout="wide")
st.title("Edge Lab — Vig & Bookmaker Margin")
st.caption("Compare implied sportsbook margin, no-vig probabilities, and market pricing across books.")


def secret(name: str) -> str:
    value = os.environ.get(name, "")
    if value:
        return value
    try:
        return str(st.secrets.get(name, ""))
    except (FileNotFoundError, KeyError):
        return ""


password = secret("EDGE_LAB_DASHBOARD_PASSWORD")
if not password:
    st.warning("This Edge Lab page is locked. Configure EDGE_LAB_DASHBOARD_PASSWORD in private server secrets.")
    st.stop()

if not st.session_state.get("edge_lab_authorized", False):
    with st.form("edge_lab_vig_unlock"):
        entered = st.text_input("Edge Lab access password", type="password")
        unlock = st.form_submit_button("Unlock")
    if unlock:
        if hmac.compare_digest(entered, password):
            st.session_state["edge_lab_authorized"] = True
            st.rerun()
        st.error("Incorrect password.")
    st.stop()

if st.button("Lock page"):
    st.session_state["edge_lab_authorized"] = False
    st.rerun()

supabase_url = secret("SUPABASE_URL").rstrip("/")
service_key = secret("SUPABASE_SERVICE_ROLE_KEY")
if not supabase_url.startswith("https://") or not service_key:
    st.error("Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as private server secrets.")
    st.stop()

hours = st.sidebar.selectbox("Quote window", [24, 48, 72, 168], index=1)
if st.sidebar.button("Refresh now"):
    st.cache_data.clear()
    st.rerun()


@st.cache_data(ttl=45, show_spinner=False)
def load_vig_data(project_url: str, _service_key: str, window_hours: int) -> dict:
    request = Request(
        f"{project_url}/functions/v1/market-vig-analytics?hours={window_hours}",
        method="GET",
        headers={
            "apikey": _service_key,
            "Authorization": f"Bearer {_service_key}",
            "Accept": "application/json",
        },
    )
    with urlopen(request, timeout=20) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not isinstance(payload, dict) or not payload.get("ok"):
        raise ValueError("Vig analytics endpoint returned an invalid response.")
    return payload


try:
    payload = load_vig_data(supabase_url, service_key, int(hours))
except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError):
    st.error("Vig data is unavailable. Check the Edge Function deployment and private Supabase secrets.")
    st.stop()

markets = pd.DataFrame(payload.get("markets") or [])
summary = pd.DataFrame(payload.get("bookSummary") or [])

if markets.empty:
    st.info(f"No market snapshots were captured in the last {hours} hours.")
    st.stop()

valid = markets[markets["price_quality_status"] == "VALID"].copy()
c1, c2, c3, c4 = st.columns(4)
c1.metric("Markets captured", f"{len(markets):,}")
c2.metric("Valid vig calculations", f"{len(valid):,}")
c3.metric("Incomplete markets", f"{int(payload.get('incompleteMarketCount') or 0):,}")
c4.metric("Price anomalies", f"{int(payload.get('anomalyMarketCount') or 0):,}")

st.subheader("Bookmaker margin by market")
if not summary.empty:
    summary = summary.sort_values("avgTheoreticalHoldPct", ascending=False)
    st.dataframe(
        summary.rename(columns={
            "league": "League", "book": "Sportsbook", "market": "Market",
            "validMarketCount": "Valid markets", "avgOverroundPct": "Avg overround %",
            "avgTheoreticalHoldPct": "Estimated hold %", "maxTheoreticalHoldPct": "Max hold %",
            "latestQuoteAt": "Latest quote",
        }),
        use_container_width=True,
        hide_index=True,
    )
    chart_data = summary.copy()
    chart_data["Book / market"] = chart_data["book"] + " · " + chart_data["market"]
    st.bar_chart(chart_data.set_index("Book / market")["avgTheoreticalHoldPct"])
else:
    st.info("No complete, valid two-sided markets are available for this window.")

st.subheader("Market-level vig")
leagues = ["All"] + sorted(markets["league"].dropna().unique().tolist())
selected_league = st.selectbox("League", leagues)
market_types = ["All"] + sorted(markets["market"].dropna().unique().tolist())
selected_market = st.selectbox("Market type", market_types)

filtered = markets.copy()
if selected_league != "All":
    filtered = filtered[filtered["league"] == selected_league]
if selected_market != "All":
    filtered = filtered[filtered["market"] == selected_market]

columns = [
    "league", "away_team", "home_team", "book", "market", "market_line",
    "away_odds", "home_odds", "over_odds", "under_odds", "draw_odds",
    "overround_pct", "theoretical_hold_pct", "no_vig_probabilities_pct",
    "price_quality_status", "captured_at",
]
columns = [column for column in columns if column in filtered.columns]
display = filtered[columns].copy()
if "no_vig_probabilities_pct" in display:
    display["no_vig_probabilities_pct"] = display["no_vig_probabilities_pct"].apply(
        lambda value: json.dumps(value, sort_keys=True) if isinstance(value, dict) else value
    )
display = display.rename(columns={
    "league": "League", "away_team": "Away", "home_team": "Home",
    "book": "Book", "market": "Market", "market_line": "Line",
    "away_odds": "Away odds", "home_odds": "Home odds",
    "over_odds": "Over odds", "under_odds": "Under odds", "draw_odds": "Draw odds",
    "overround_pct": "Overround %", "theoretical_hold_pct": "Estimated hold %",
    "no_vig_probabilities_pct": "No-vig probabilities %",
    "price_quality_status": "Data status", "captured_at": "Captured at",
})
st.dataframe(display, use_container_width=True, hide_index=True)

st.caption(
    "Estimated hold is calculated from the prices currently stored; it is not a sportsbook's actual profit. "
    "Actual profit requires handle, payouts, and liability data that sportsbooks generally do not publish. "
    "Only complete, valid outcome sets are included in hold rankings. Player props and sharp-book comparisons "
    "will appear once those quote feeds are populated."
)
