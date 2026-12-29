import io
import warnings
import numpy as np
import pandas as pd

warnings.simplefilter('ignore')
people = pd.read_csv(io.StringIO('name,when,x,y\na,2024-01-01,1.5,3\nb,2024-02-29T12:30:00+02:00,2.5,4\na,2024-03-01,,5\n'))
print(people, people.dtypes, people.describe(), sep='\n')
people['when'] = pd.to_datetime(people['when'], utc=True, format='ISO8601')
print(people.groupby('name')[['x', 'y']].agg(['mean', 'sum', 'count', 'std']))
print(people.set_index('when').y.resample('ME').sum())
print(people.to_json(orient='records', date_format='iso'), people.to_csv(), people._repr_html_())
print(pd.read_json(io.StringIO(people.to_json(date_format='iso'))))
print(people.merge(pd.DataFrame({'name': ['a', 'b'], 'z': [1, 2]})).pivot_table(index='name', values='z', aggfunc='sum'))
print(pd.Series(range(10)).rolling(3).mean().tolist(), pd.Series(range(10)).ewm(span=3).std().round(6).tolist())
print(pd.Timestamp('2024-02-29') + pd.DateOffset(years=1), pd.Timedelta('1 days 2 hours').isoformat(), pd.Timestamp('2024-07-01 12:00', tz='Europe/Paris').tz_convert('America/New_York'))
print(pd.period_range('2024-01', periods=3, freq='M'), pd.interval_range(0, 3), pd.Series(['a', 'b', 'a'], dtype='category').cat.codes.tolist())
print(pd.Series(['x1', 'y2']).str.extract(r'(\w)(\d)').values.tolist(), pd.DataFrame({'a': pd.arrays.SparseArray([0, 0, 1])}).sum().tolist())

generator = np.random.default_rng(7)
size = 50_000
events = pd.DataFrame({'key': generator.integers(0, 500, size), 'value': generator.random(size), 'time': pd.date_range('2024-01-01', periods=size, freq='min')})
print(events.groupby('key').value.agg(['mean', 'min', 'max', 'median', 'var']).head())
print(events.sort_values(['key', 'value']).head(), events.nlargest(3, 'value'), events.value.rank().sum())
print(events.set_index('time').value.resample('D').mean().tail(3), events.time.dt.day_name().value_counts())
print(pd.concat([events, events]).drop_duplicates().shape, events.pivot_table(index=events.time.dt.hour, values='value').round(4).T)
print(len(events.merge(events.head(100), on='key')), pd.cut(events.value, 4).value_counts().sort_index(), pd.crosstab(events.key % 3, events.value > 0.5))

for attempt in (lambda: people['absent'], lambda: pd.to_datetime('zz'), lambda: people.loc[9], lambda: pd.Series([1]).astype('nothing'), lambda: pd.Timestamp('2300-01-01').as_unit('ns')):
    try:
        attempt()
    except Exception as error:
        print(type(error).__name__, error)
