"""Find a date in a chat message: "2027-03-14", "14/03/2027", "14 March", "March 14th 2027", "today", "tomorrow",
"next friday". Day-first for numeric dates (Sri Lankan style). A date with no year means its next occurrence."""
import re
from datetime import date, timedelta

MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"], 1)}
MONTHS.update({name[:3]: i for name, i in list(MONTHS.items())})
WEEKDAYS = {d: i for i, d in enumerate(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])}

_MONTH = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
_ISO = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
_NUMERIC = re.compile(r"\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b")
_DAY_MONTH = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+" + _MONTH + r"\b,?(?:\s+(\d{4}))?")
_MONTH_DAY = re.compile(r"\b" + _MONTH + r"\s+(\d{1,2})(?:st|nd|rd|th)?\b,?(?:\s+(\d{4}))?")
_WEEKDAY = re.compile(r"\b(?:(this|next|on)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b")


def _make(year, month, day, today, year_given):
    try:
        d = date(year, month, day)
    except ValueError:
        return None
    if not year_given and d < today:
        try:
            d = date(year + 1, month, day)
        except ValueError:
            return None
    return d


def find_date(text: str, today: date) -> date | None:
    t = text.lower()
    if re.search(r"\btoday\b", t):
        return today
    if re.search(r"\btomorrow\b", t):
        return today + timedelta(days=1)
    if m := _ISO.search(t):
        return _make(int(m[1]), int(m[2]), int(m[3]), today, True)
    if m := _DAY_MONTH.search(t):
        return _make(int(m[3]) if m[3] else today.year, MONTHS[m[2][:3]], int(m[1]), today, bool(m[3]))
    if m := _MONTH_DAY.search(t):
        return _make(int(m[3]) if m[3] else today.year, MONTHS[m[1][:3]], int(m[2]), today, bool(m[3]))
    if m := _NUMERIC.search(t):
        year = m[3]
        if year:
            year = int(year) + (2000 if len(year) == 2 else 0)
        return _make(year or today.year, int(m[2]), int(m[1]), today, bool(year))
    if m := _WEEKDAY.search(t):
        ahead = (WEEKDAYS[m[2]] - today.weekday()) % 7 or 7  # the coming one; "next friday" is read the same way
        return today + timedelta(days=ahead)
    return None
