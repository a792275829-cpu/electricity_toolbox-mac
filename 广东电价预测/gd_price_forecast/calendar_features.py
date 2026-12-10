"""Official holiday features shared with the market report."""
from functools import lru_cache

import pandas as pd

from toolbox_shared.china_calendar import CALENDAR_SOURCES, HOLIDAY_PERIODS, is_workday, is_adjusted_workday


@lru_cache(maxsize=1)
def _calendar():
    return [(kind, pd.Timestamp(start), pd.Timestamp(end)) for kind, start, end in HOLIDAY_PERIODS]


def calendar_features(dates: pd.Series) -> pd.DataFrame:
    periods = _calendar()
    def workday(d):
        return is_workday(d.date())
    rows = {}
    for day in pd.to_datetime(dates).dt.normalize().unique():
        day = pd.Timestamp(day)
        known = day.year in CALENDAR_SOURCES
        row = dict(calendar_known=int(known), is_workday=int(workday(day)) if known else float('nan'),
                   is_adjusted_workday=int(is_adjusted_workday(day.date())), holiday_kind=0, holiday_length=0,
                   holiday_day=0, holiday_days_remaining=0, is_holiday_last=0,
                   post_holiday_workday=0, days_until_holiday=29, days_after_holiday=29)
        for kind, start, end in periods:
            if start <= day <= end:
                row.update(holiday_kind=kind, holiday_length=(end-start).days+1,
                           holiday_day=(day-start).days+1, holiday_days_remaining=(end-day).days,
                           is_holiday_last=int(day == end))
            if start > day:
                row['days_until_holiday'] = min(row['days_until_holiday'], (start-day).days)
            if end < day:
                elapsed = (day-end).days
                row['days_after_holiday'] = min(row['days_after_holiday'], elapsed)
                if elapsed <= 10 and workday(day):
                    count = sum(workday(d) for d in pd.date_range(end+pd.Timedelta(days=1), day))
                    if count <= 5:
                        row['post_holiday_workday'] = count
        rows[day] = row
    lookup = pd.DataFrame.from_dict(rows, orient='index')
    return lookup.reindex(pd.to_datetime(dates).dt.normalize()).set_axis(dates.index)
