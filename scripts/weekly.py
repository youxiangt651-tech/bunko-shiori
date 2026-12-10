# カクヨムのタグ集計を週1回取得して public/data/weeks.json に書き足す
#   1. 週間ランキング（全12ジャンル・最終ページまで）
#   2. 公開から30日以内の新作（初回は30日分、2回目からは前回以降の分だけ）
#   3. 各タグの総作品数
# アクセスは1回ずつ順番に、WAIT秒あけて行う。失敗したら1回だけ待って再試行し、
# それでもだめなら何も書き換えずに終了する。
import gzip, json, os, re, sys, time, urllib.parse, urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

WAIT = 3
UA = 'bunko-shiori-stats (+https://youxiangt651-tech.github.io/bunko-shiori/)'
GENRES = ['fantasy', 'action', 'sf', 'love_story', 'romance', 'drama',
          'horror', 'mystery', 'nonfiction', 'history', 'criticism', 'others']
NEW_GENRES = GENRES + ['fan_fiction']
TEST = os.environ.get('TEST') == '1'          # 動作確認用（取得量を大きく減らす）

# --- 安全装置：カクヨムの robots.txt（機械向けの立ち入り案内）を毎回確かめる ---
# 読みに行くページが「立ち入り禁止」になっていたら、何も取得せずに終了する。
# 待ち時間の指定（Crawl-delay）が WAIT より長ければ、そちらに合わせる。
import urllib.error, urllib.request, urllib.robotparser
_rp = urllib.robotparser.RobotFileParser()
try:
    _req = urllib.request.Request('https://kakuyomu.jp/robots.txt', headers={'User-Agent': UA})
    with urllib.request.urlopen(_req, timeout=30) as _r:
        _rp.parse(_r.read().decode('utf-8', 'ignore').splitlines())
except urllib.error.HTTPError as e:
    if e.code != 404:   # 404（robots.txt が無い）は制限なし。それ以外は念のため止める
        raise SystemExit(f'robots.txt を確認できなかったので、念のため取得せずに終了します ({e})')
    _rp.parse([])
except Exception as e:
    raise SystemExit(f'robots.txt を確認できなかったので、念のため取得せずに終了します ({e})')
for _path in ['/rankings/fantasy/weekly', '/search', '/tags/test']:
    if not _rp.can_fetch(UA, 'https://kakuyomu.jp' + _path):
        raise SystemExit(f'robots.txt で {_path} が立ち入り禁止になったので、取得せずに終了します')
WAIT = max(WAIT, _rp.crawl_delay(UA) or 0)
# --- ここまで ---


WEEKS = 'public/data/weeks.json'
NEW_DB = 'data/new_works.json.gz'
JST = timezone(timedelta(hours=9))
now = datetime.now(JST)
date = now.strftime('%Y-%m-%d')
cut = (datetime(now.year, now.month, now.day, tzinfo=JST) - timedelta(days=30)) \
    .astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def get(url):
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode('utf-8', 'ignore')
            time.sleep(WAIT)
            return body
        except Exception as e:
            if attempt:
                raise SystemExit(f'取得に失敗したので終了します: {url} ({e})')
            time.sleep(60)


def apollo(html):
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        raise SystemExit('ページの形式が変わったようです。終了します。')
    return json.loads(m.group(1))['props']['pageProps']['__APOLLO_STATE__']


# 1. 週間ランキング
ranked = []
for g in GENRES[:2] if TEST else GENRES:
    for p in range(1, 2 if TEST else 200):
        ap = apollo(get(f'https://kakuyomu.jp/rankings/{g}/weekly?work_variation=all&page={p}'))
        key = [k for k in ap['ROOT_QUERY'] if k.startswith('rankedWorks')][0]
        nodes = ap['ROOT_QUERY'][key]['nodes']
        for i, n in enumerate(nodes):
            w = ap[n['__ref']]
            ranked.append({'id': w['id'], 'genre': g, 'rank': (p - 1) * 100 + i + 1,
                           'stars': w.get('totalReviewPoint'),
                           'publishedAt': w.get('publishedAt'),
                           'lastEpisodePublishedAt': w.get('lastEpisodePublishedAt'),
                           'tags': w.get('tagLabels', [])})
        if len(nodes) < 100:
            break
print('ランキング', len(ranked), '作品', flush=True)

# 2. 新作（公開から30日以内）
db = {}
if os.path.exists(NEW_DB):
    with gzip.open(NEW_DB, 'rt', encoding='utf-8') as f:
        db = {w['id']: w for w in json.load(f)}
latest = defaultdict(str)
for w in db.values():
    latest[w['genre']] = max(latest[w['genre']], w['publishedAt'])
for g in NEW_GENRES[:1] if TEST else NEW_GENRES:
    # 前回いちばん新しかった作品の1日前まで（初回は30日前まで）さかのぼる
    stop = cut
    if latest[g]:
        back = (datetime.strptime(latest[g], '%Y-%m-%dT%H:%M:%SZ') - timedelta(days=1)) \
            .strftime('%Y-%m-%dT%H:%M:%SZ')
        stop = max(cut, back)
    for p in range(1, 3 if TEST else 501):
        ap = apollo(get(f'https://kakuyomu.jp/search?order=published_at&genre_name={g}&page={p}'))
        key = [k for k in ap['ROOT_QUERY'] if k.startswith('searchWorks')][0]
        works = [ap[n['__ref']] for n in ap['ROOT_QUERY'][key]['nodes']]
        for w in works:
            if w['publishedAt'] >= cut:
                db[w['id']] = {'id': w['id'], 'genre': g, 'publishedAt': w['publishedAt'],
                               'tags': w.get('tagLabels', [])}
        if not works or works[-1]['publishedAt'] < stop:
            break
db = {k: w for k, w in db.items() if w['publishedAt'] >= cut}
print('新作', len(db), '作品', flush=True)

# 3. タグの選定と総作品数
weeks = json.load(open(WEEKS, encoding='utf-8')) if os.path.exists(WEEKS) else []
prev = sorted(weeks, key=lambda x: x['date'])[-1]['tags'] if weeks else []
all_count = Counter(t for w in ranked for t in set(w['tags']))
top_count = Counter(t for w in ranked if w['rank'] <= 100 for t in set(w['tags']))
tags = {r['tag'] for r in prev} | {t for t in all_count if top_count[t] >= 3 or all_count[t] >= 40}
if TEST:
    tags = sorted(tags)[:3]
total = {}
for t in sorted(tags):
    m = re.search(r'>\s*([\d,]+)作品\s*<', get('https://kakuyomu.jp/tags/' + urllib.parse.quote(t)))
    if m:
        total[t] = int(m.group(1).replace(',', ''))
print('タグ', len(total), '個', flush=True)

# 4. 集計
gsize = Counter(w['genre'] for w in ranked)
wr, top, exp, nwr, ntop = Counter(), Counter(), defaultdict(float), Counter(), Counter()
for w in ranked:
    new = (w['publishedAt'] or '') >= cut
    for t in set(w['tags']):
        wr[t] += 1
        exp[t] += 100 / gsize[w['genre']]
        if w['rank'] <= 100:
            top[t] += 1
        if new:
            nwr[t] += 1
            ntop[t] += w['rank'] <= 100
new30 = Counter(t for w in db.values() for t in set(w['tags']))

# 更新時刻の集計：この1週間に更新されたランクイン作品を、最終更新の曜日・時間（日本時間）で分ける
# n＝作品数、top＝ジャンル別上位100入り数、exp＝ジャンルの入りやすさから見込まれる上位100入り数
upd_hours = [{'n': 0, 'top': 0, 'exp': 0.0} for _ in range(24)]
upd_days = [{'n': 0, 'top': 0, 'exp': 0.0} for _ in range(7)]   # 0＝月曜
for w in ranked:
    ts = w.get('lastEpisodePublishedAt')
    if not ts:
        continue
    try:
        t = datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone(JST)
    except ValueError:
        continue
    if not (now - timedelta(days=7) <= t <= now):
        continue
    for cell in (upd_hours[t.hour], upd_days[t.weekday()]):
        cell['n'] += 1
        cell['top'] += w['rank'] <= 100
        cell['exp'] += 100 / gsize[w['genre']]
for cell in upd_hours + upd_days:
    cell['exp'] = round(cell['exp'], 3)
entry = {
    'date': date,
    'dateLabel': f'{now.year}年{now.month}月{now.day}日',
    'source': 'カクヨム 週間ランキング（全12ジャンル・短編長編すべて、最終ページまで）、各タグページの作品数、'
              '公開日順の検索結果（公開から30日以内の作品） https://kakuyomu.jp/rankings/all/weekly',
    'caution': '本ページはカクヨムの公開ページをもとにした独自の集計で、公式のランキング・評価ではありません。'
               '「新作」は公開から30日以内の作品です。作品数の少ないタグは数字が大きく振れやすくなります。',
    'updateTimes': {'hours': upd_hours, 'weekdays': upd_days},
    'tags': [{'tag': t, 'totalWorks': n, 'weeklyRanked': wr[t], 'genreTop100': top[t],
              'newWeeklyRanked': nwr[t], 'newGenreTop100': ntop[t],
              'expectedTop100': round(exp[t], 3), 'newWorks30d': new30[t]}
             for t, n in sorted(total.items()) if n],
}

# 5. 保存（ここまで来たときだけ書き換える）
if TEST:
    print(json.dumps(entry, ensure_ascii=False)[:600])
    sys.exit()
weeks = [x for x in weeks if x['date'] != date] + [entry]
weeks.sort(key=lambda x: x['date'], reverse=True)
with open(WEEKS, 'w', encoding='utf-8') as f:
    f.write(json.dumps(weeks, ensure_ascii=False, separators=(',', ':')) + '\n')
os.makedirs('data/weekly', exist_ok=True)
with gzip.open(f'data/weekly/{date}-ranking.json.gz', 'wt', encoding='utf-8') as f:
    json.dump(ranked, f, ensure_ascii=False, separators=(',', ':'))
with gzip.open(NEW_DB, 'wt', encoding='utf-8') as f:
    json.dump(list(db.values()), f, ensure_ascii=False, separators=(',', ':'))
print(f'{date} の週を書き足しました（タグ {len(entry["tags"])} 個）')
