import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, ExternalLink, Search, Share2, TrendingUp } from 'lucide-react';
import './style.css';

type Tag = {
  tag: string;
  totalWorks: number;
  weeklyRanked: number;
  genreTop100: number;
  rankingRate: number;
  top100Per1000: number;
  newWeeklyRanked?: number;
  newGenreTop100?: number;
  newTopReachRate?: number;
  topReachRate?: number;
  expectedTop100?: number;
  newWorks30d?: number;
  expectedRatio?: number;
  newHitRate?: number;
};
type UpdateCell = { n: number; top: number; exp: number };
type WeekdayDay = UpdateCell & { date: string; complete: boolean };
type WeekdayStats = { updatedAt: string | null; firstObserved: string | null; weeks: { weekStart: string; days: WeekdayDay[] }[] };
type Week = {
  updateTimes?: { hours: UpdateCell[]; weekdays: UpdateCell[] };
  date: string;
  dateLabel: string;
  source?: string;
  caution: string;
  tags: Tag[];
};

// 割合はデータに入っていなくてもここで計算する（入っていても同じ式で上書き）
const ratio = (a: number, b: number) => (b ? a / b : 0);
const enrich = (t: Tag): Tag => ({
  ...t,
  rankingRate: ratio(t.weeklyRanked, t.totalWorks),
  top100Per1000: ratio(t.genreTop100, t.totalWorks) * 1000,
  topReachRate: ratio(t.genreTop100, t.weeklyRanked),
  ...(typeof t.newWeeklyRanked === 'number' && typeof t.newGenreTop100 === 'number'
    ? { newTopReachRate: ratio(t.newGenreTop100, t.newWeeklyRanked) } : {}),
  ...(typeof t.expectedTop100 === 'number' ? { expectedRatio: ratio(t.genreTop100, t.expectedTop100) } : {}),
  ...(typeof t.newWorks30d === 'number' && typeof t.newGenreTop100 === 'number'
    ? { newHitRate: ratio(t.newGenreTop100, t.newWorks30d) } : {}),
});

type Scored = Tag & { score: number };
type Row = Scored & { change: number | null };
type SortKey = MetricKey;
const MIN_WORKS_FOR_RISING = 300;
const MIN_WORKS_DEFAULT = 100;

// タグ偏差値：全タグの平均を50、標準偏差を10とした点数。
// ①上位100入り数 ÷ 作品数（実力）と ②新作の上位100入り数 ÷ 作品数（勢い）を半分ずつ合わせる。
// 作品数の少ないタグは数字が暴れやすいので、作品数 PRIOR_WORKS 作ぶんの「平均的な作品」を足して落ち着かせる。
const PRIOR_WORKS = 300;
const PICK_MIN_WORKS = 300;

type MetricKey = 'score' | 'change' | 'top100Per1000' | 'expectedRatio' | 'topReachRate' | 'totalWorks' | 'weeklyRanked' | 'rankingRate' | 'newWorks30d' | 'newHitRate' | 'newWeeklyRanked' | 'newGenreTop100' | 'newTopReachRate';
const METRICS: { key: MetricKey; label: string; group: string; desc: string }[] = [
  { key: 'score', label: 'タグ偏差値', group: '総合', desc: `このサイトの総合点です。テストの偏差値と同じで、50が全タグの平均。数字が大きいほど上位です。「作品数のわりにランキング上位へ入った割合（実力）」と「30日以内の新作のうち上位に入った割合（勢い）」を半分ずつ合わせています。ジャンルによって上位100位への入りやすさが違うため（作品の少ないジャンルほど入りやすい）、その差は補正済みです。作品数の少ないタグは数字が大きく振れやすいため、平均的な作品を少し足してならしています。` },
  { key: 'change', label: '前週比', group: '総合', desc: 'タグ偏差値の、前の週との差です。プラスなら先週より勢いが増しています。' },
  { key: 'top100Per1000', label: '上位入り / 1,000作品', group: '上位に入る力', desc: 'そのタグの作品1,000作あたり、ジャンル別の週間ランキング100位以内に何作入ったか。ならす前の素の数字です。' },
  { key: 'expectedRatio', label: '上位入りの期待比', group: '上位に入る力', desc: '実際の上位100入り数 ÷ ジャンルの入りやすさから見込まれる数。1.0なら見込みどおり、2.0なら見込みの2倍上位に入っています。' },
  { key: 'topReachRate', label: '上位到達率', group: '上位に入る力', desc: '今週ランクインした作品のうち、ジャンル別100位以内まで届いた割合です。' },
  { key: 'totalWorks', label: '作品数', group: '規模', desc: 'タグページに表示される作品数です。' },
  { key: 'weeklyRanked', label: '今週ランクイン', group: '規模', desc: '週間ランキング（全ジャンル合計 約19,000作品）に入った、そのタグの作品数です。' },
  { key: 'rankingRate', label: 'ランクイン率', group: '規模', desc: '今週ランクイン ÷ 作品数。タグの作品のうち、どれだけがランキングに顔を出したかです。' },
  { key: 'newWorks30d', label: '新作数', group: '新作', desc: '公開から30日以内の作品のうち、そのタグがついている作品数です（ランクインしていない作品も含みます）。' },
  { key: 'newHitRate', label: '新作の上位入り率', group: '新作', desc: '新作の上位100入り ÷ 新作数。この30日に書かれた新作のうち、上位100位まで届いた割合です。' },
  { key: 'newWeeklyRanked', label: '新作ランクイン', group: '新作', desc: '公開から30日以内の作品のうち、今週ランクインした作品数です。' },
  { key: 'newGenreTop100', label: '新作の上位100入り', group: '新作', desc: '公開から30日以内の作品のうち、ジャンル別の週間ランキング100位以内に入った作品数です。' },
  { key: 'newTopReachRate', label: '新作の上位到達率', group: '新作', desc: '新作の上位100入り ÷ 新作ランクイン。ランクインした新作のうち、上位まで届いた割合です。' },
];
const METRIC_GROUPS = [...new Set(METRICS.map((m) => m.group))];
// 穴場タグ：作品数が少ないのに上位入りが目立つタグ（偏差値ではならされてしまうものを拾う）
const NICHE_MIN_WORKS = 30;
const NICHE_MAX_WORKS = 300;
const NICHE_MIN_HITS = 3;
const isEventTag = (tag: string) => /カクヨムコン|コンテスト|賞$/.test(tag);
const standardize = (xs: number[]) => {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) || 1;
  return xs.map((x) => (x - mean) / sd);
};
const NEW_PRIOR_WORKS = 30;   // 勢い：新作30作ぶんの平均的な新作を足してならす
const GENRE_PRIOR_RANKED = 10; // ジャンル補正：ランクイン10作ぶんは全体平均のジャンル構成とみなす
const computeScores = (tags: Tag[]) => {
  const map = new Map<string, number>();
  if (tags.length === 0) return map;
  const sum = (f: (t: Tag) => number) => tags.reduce((a, t) => a + f(t), 0);
  const hasGenre = tags.every((t) => typeof t.expectedTop100 === 'number');
  const hasNewWorks = tags.every((t) => typeof t.newWorks30d === 'number' && typeof t.newGenreTop100 === 'number');
  // ジャンル補正係数：そのタグのランクイン作品が「上位100に入りやすいジャンル」にどれだけ寄っているか（1が平均）
  const avgEase = hasGenre ? sum((t) => t.expectedTop100 ?? 0) / (sum((t) => t.weeklyRanked) || 1) : 1;
  const ease = tags.map((t) => (hasGenre
    ? (((t.expectedTop100 ?? 0) + GENRE_PRIOR_RANKED * avgEase) / (t.weeklyRanked + GENRE_PRIOR_RANKED)) / avgEase
    : 1));
  const logRate = (hits: number, base: number, avg: number, prior: number) => Math.log((hits + prior * avg) / (base + prior));
  // 実力：ジャンル補正した上位100入り数 ÷ 作品数
  const adjTop = tags.map((t, i) => t.genreTop100 / ease[i]);
  const avgTop = adjTop.reduce((a, b) => a + b, 0) / (sum((t) => t.totalWorks) || 1);
  const strength = standardize(tags.map((t, i) => logRate(adjTop[i], t.totalWorks, avgTop, PRIOR_WORKS)));
  let combined = strength;
  if (hasNewWorks) {
    // 勢い：ジャンル補正した新作の上位100入り数 ÷ 30日以内の新作数
    const adjNew = tags.map((t, i) => (t.newGenreTop100 ?? 0) / ease[i]);
    const avgNew = adjNew.reduce((a, b) => a + b, 0) / (sum((t) => t.newWorks30d ?? 0) || 1);
    const momentum = standardize(tags.map((t, i) => logRate(adjNew[i], t.newWorks30d ?? 0, avgNew, NEW_PRIOR_WORKS)));
    combined = strength.map((v, i) => (v + momentum[i]) / 2);
  } else if (tags.every((t) => typeof t.newGenreTop100 === 'number')) {
    const avgNew = sum((t) => t.newGenreTop100 ?? 0) / (sum((t) => t.totalWorks) || 1);
    const momentum = standardize(tags.map((t) => logRate(t.newGenreTop100 ?? 0, t.totalWorks, avgNew, PRIOR_WORKS)));
    combined = strength.map((v, i) => (v + momentum[i]) / 2);
  }
  standardize(combined).forEach((z, i) => map.set(tags[i].tag, 50 + 10 * z));
  return map;
};
// 公開ページのURL（Xで共有するリンク）。空のときは開いているページのURLを使う
const SITE_URL = 'https://youxiangt651-tech.github.io/bunko-shiori/';
const weekFromLocation = () => {
  // 週の指定は3通り：/w/2026-12-07/（シェア用ページ）、?week=2026-12-07、#week-2026-12-07（古いリンク）
  const path = window.location.pathname.match(/\/w\/(\d{4}-\d{2}-\d{2})\/?$/);
  const hash = window.location.hash.match(/^#week-(\d{4}-\d{2}-\d{2})$/);
  return path?.[1] ?? hash?.[1] ?? new URLSearchParams(window.location.search).get('week');
};
const number = new Intl.NumberFormat('ja-JP');
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const opt = (value: number | undefined, format: (v: number) => string) => (value === undefined || value === null ? '—' : format(value));
const perThousand = (value: number) => value.toFixed(1);
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)}`;
const changeClass = (value: number | null) => (value === null ? 'change-none' : value > 0 ? 'change-up' : value < 0 ? 'change-down' : 'change-flat');


// ---- 期待比の棒グラフ（縦軸つき・1.0の線は全幅で棒の上に描く） ----
type RcBar = { key: string; value: number | null; color: string; partial?: boolean; detail: string };
type RcGroup = { label: string; showLabel: boolean; bars: RcBar[] };
function RatioChart({ groups, height, picked, onPick, label, refLine = 1 }: { groups: RcGroup[]; height: number; picked: string | null; onPick: (key: string) => void; label: string; refLine?: number | null }) {
  const values = groups.flatMap((g) => g.bars.map((b) => b.value ?? 0));
  const isRatio = refLine !== null;
  const peak = Math.max(isRatio ? 1 : 1, ...values);
  // 目盛り：期待比は0.25か0.5刻み、件数は1・2・5×10のべき乗の刻みで4〜5本
  const step = isRatio ? (peak <= 1.6 ? 0.25 : 0.5) : (() => {
    const raw = (peak * 1.08) / 5;
    const p10 = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((m) => m * p10).find((m) => m >= raw) ?? 10 * p10;
  })();
  const top = isRatio ? Math.max(1.25, Math.ceil((peak * 1.08) / step) * step) : Math.ceil((peak * 1.08) / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(Number(t.toFixed(2)));
  const pos = (v: number) => `${(v / top) * 100}%`;
  // どの曜日も棒の幅をそろえ、データのある棒だけを、ラベルの真上に寄せて並べる
  const slots = Math.max(1, ...groups.map((g) => g.bars.length));
  const fmt = (t: number) => (isRatio ? (step < 0.5 ? t.toFixed(2).replace(/0$/, '') : t.toFixed(1)).replace(/\.0+$/, '') : number.format(t));
  return (
    <div className={`rc ${isRatio ? '' : 'is-count'}`} style={{ ['--h' as string]: `${height}px` }} role="group" aria-label={label}>
      <div className="rc-y" aria-hidden="true">
        {ticks.map((t) => <span key={t} className={isRatio && t === 1 ? 'is-one' : ''} style={{ bottom: pos(t) }}>{fmt(t)}</span>)}
      </div>
      <div className="rc-plot">
        {ticks.map((t) => <div key={t} className={`rc-grid ${t === 0 ? 'is-base' : ''}`} style={{ bottom: pos(t) }} />)}
        <div className="rc-cols" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>
          {groups.map((g) => (
            <div className="rc-group" key={g.label}>
              {g.bars.filter((b) => b.value !== null).map((b) => (
                <button type="button" key={b.key} className={`rc-bar ${b.partial ? 'is-partial' : ''} ${picked === b.key ? 'is-picked' : ''}`}
                  style={{ width: `${100 / slots}%` }} onClick={() => onPick(b.key)} aria-label={b.detail}>
                  {b.value !== null && <i style={{ height: pos(Math.min(b.value, top)), backgroundColor: b.color }} />}
                </button>
              ))}
            </div>
          ))}
        </div>
        {isRatio && <div className="rc-one" style={{ bottom: pos(refLine ?? 1) }} />}
      </div>
      <div />
      <div className="rc-x" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>
        {groups.map((g) => <span key={g.label}>{g.showLabel ? g.label : ''}</span>)}
      </div>
    </div>
  );
}

function App() {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [selected, setSelected] = useState('');
  const [missingWeek, setMissingWeek] = useState<string | null>(null);
  const [olderLink, setOlderLink] = useState<string | null>(null);
  const [weekday, setWeekday] = useState<WeekdayStats | null>(null);
  const [wdPick, setWdPick] = useState<string | null>(null);
  const [utMetric, setUtMetric] = useState<'ratio' | 'n' | 'top'>('ratio');
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/weekday.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setWeekday(data))
      .catch(() => setWeekday(null));
  }, []);
  const [utPick, setUtPick] = useState<string | null>(null);
  // 章の開け閉め：スマートフォンでは最初は全部たたむ（見出しの横に中身のひと言を出す）
  const [openSecs, setOpenSecs] = useState<Set<string>>(() => {
    const all = ['picks', 'rising', 'niche', 'update', 'all', 'guide'];
    let narrow = false;
    try { narrow = window.matchMedia('(max-width: 600px)').matches; } catch { /* 広い画面として扱う */ }
    return new Set(narrow ? [] : all);
  });
  const toggleSec = (key: string) => setOpenSecs((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const openSec = (key: string) => setOpenSecs((prev) => new Set(prev).add(key));
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(50);
  const [showSmall, setShowSmall] = useState(false);
  // スマートフォンのカード：押したタグだけ詳細を開く
  const [openRows, setOpenRows] = useState<Set<string>>(new Set());
  const toggleRow = (tag: string) => setOpenRows((prev) => { const next = new Set(prev); if (next.has(tag)) next.delete(tag); else next.add(tag); return next; });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/weeks.json`)
      .then((response) => {
        if (!response.ok) throw new Error('週次データを読み込めませんでした');
        return response.json() as Promise<Week[]>;
      })
      .then((data) => {
        const ordered = data.map((w) => ({ ...w, tags: w.tags.map(enrich) })).sort((a, b) => b.date.localeCompare(a.date));
        setWeeks(ordered);
        const fromUrl = weekFromLocation();
        const match = ordered.find((week) => week.date === fromUrl);
        const latest = ordered[0];
        // 開いたときは、いつも最新の週を表示する（古い週のリンクから来たときは、切り替えボタンを出す）
        if (latest) setSelected(latest.date);
        if (fromUrl && latest && fromUrl !== latest.date) {
          if (match) setOlderLink(match.date);
          else setMissingWeek(fromUrl);
          try { window.history.replaceState(null, '', './'); } catch { /* 表示には影響なし */ }
        }
      })
      .catch(() => setWeeks([]))
      .finally(() => setLoading(false));
  }, []);

  const week = weeks.find((item) => item.date === selected) ?? weeks[0];
  const weekIndex = week ? weeks.indexOf(week) : -1;
  const previous = weekIndex >= 0 ? weeks[weekIndex + 1] : undefined;
  const issueNumber = weekIndex >= 0 ? weeks.length - weekIndex : 1;
  const scores = useMemo(() => computeScores(week?.tags ?? []), [week]);
  const prevScores = useMemo(() => computeScores(previous?.tags ?? []), [previous]);

  // 前週比：タグ偏差値の差。前週にないタグは null
  const rows = useMemo<Row[]>(() => {
    if (!week) return [];
    return week.tags.map((item) => {
      const score = scores.get(item.tag) ?? 50;
      const old = prevScores.get(item.tag);
      return { ...item, score, change: old === undefined ? null : score - old };
    });
  }, [week, scores, prevScores]);

  const leaders = useMemo<Row[]>(
    () => rows.filter((item) => item.totalWorks >= PICK_MIN_WORKS).sort((a, b) => b.score - a.score).slice(0, 3),
    [rows],
  );

  const rising = useMemo(
    () => rows
      .filter((item) => item.change !== null && item.change > 0 && item.totalWorks >= MIN_WORKS_FOR_RISING)
      .sort((a, b) => (b.change ?? 0) - (a.change ?? 0))
      .slice(0, 5),
    [rows],
  );

  const niche = useMemo(
    () => rows
      .filter((item) => item.totalWorks >= NICHE_MIN_WORKS && item.totalWorks < NICHE_MAX_WORKS && item.genreTop100 >= NICHE_MIN_HITS && !isEventTag(item.tag))
      .sort((a, b) => b.top100Per1000 - a.top100Per1000)
      .slice(0, 5),
    [rows],
  );

  const filteredTags = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ja-JP');
    // 値がないもの（前週比が出ないタグなど）は、どちらの向きでも最後に回す
    const value = (item: Row): number | null => {
      const v = sortKey === 'change' ? item.change : item[sortKey];
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    };
    const dir = sortDir === 'desc' ? -1 : 1;
    return rows
      .filter((item) => showSmall || normalized || item.totalWorks >= MIN_WORKS_DEFAULT)
      .filter((item) => !normalized || item.tag.toLocaleLowerCase('ja-JP').includes(normalized))
      .sort((a, b) => {
        const va = value(a); const vb = value(b);
        if (va === null || vb === null) return va === vb ? a.tag.localeCompare(b.tag, 'ja') : va === null ? 1 : -1;
        return (va - vb) * dir || a.tag.localeCompare(b.tag, 'ja');
      });
  }, [rows, query, sortKey, sortDir, showSmall]);

  const selectWeek = (date: string) => {
    setSelected(date);
    setVisibleCount(50);
    setMissingWeek(null);
    setOlderLink(null);
    // 最新の週はURLに日付を付けない（あとで開き直したときに古い週が出ないように）
    try { window.history.replaceState(null, '', date === weeks[0]?.date ? './' : `./?week=${date}`); } catch { /* 表示には影響なし */ }
  };

  useEffect(() => {
    const onHash = () => { const date = weekFromLocation(); if (date && weeks.some((w) => w.date === date)) { setSelected(date); setOlderLink(null); setMissingWeek(null); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [weeks]);

  // ランキングごとのX投稿リンク。本文に上位3つ、末尾に #カクヨム ＋その3タグだけを並べる
  const shareLinks = useMemo(() => {
    if (!week) return { picks: '', rising: '', niche: '' };
    const hashtag = (tag: string) => {
      const cleaned = tag.replace(/[^\p{L}\p{N}_ー]/gu, '');
      return cleaned && !/^\d+$/.test(cleaned) ? `#${cleaned}` : '';
    };
    const base = SITE_URL || window.location.href.split('#')[0];
    // 週ごとにURLが変わるので、Xが新しいカード画像を読み直す
    // 週ごとの専用ページ（カード画像とタイトルがその週のもの）を共有する
    const url = `${base.split('?')[0].replace(/w\/\d{4}-\d{2}-\d{2}\/?$/, '')}w/${week.date}/`;
    const build = (title: string, items: { tag: string; value: string }[]) => {
      if (items.length === 0) return '';
      const top = items.slice(0, 3);
      const lines = top.map((item, index) => `${index + 1}. ${item.tag}（${item.value}）`).join('\n');
      const tags = [...new Set(['#カクヨム', ...top.map((item) => hashtag(item.tag))])].filter(Boolean).join(' ');
      const text = `カクヨム タグトレンド｜${week.dateLabel}\n${title}\n${lines}\n\n${tags}`;
      return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    };
    return {
      picks: build('タグ偏差値 今週のおすすめ', leaders.map((item) => ({ tag: item.tag, value: perThousand(item.score) }))),
      rising: build('先週から伸びたタグ', rising.map((item) => ({ tag: item.tag, value: `前週比${signed(item.change ?? 0)}` }))),
      niche: build('小さいけれど光っているタグ', niche.map((item) => ({ tag: item.tag, value: `${item.totalWorks}作中${item.genreTop100}作が上位入り` }))),
    };
  }, [week, leaders, rising, niche]);
  const shareUrl = shareLinks.picks;
  const shareButton = (href: string) => (href
    ? <a className="section-share" href={href} target="_blank" rel="noreferrer"><Share2 size={15} aria-hidden="true" />この3つをXでシェア</a>
    : null);

  if (loading) return <main className="loading"><span className="brand-mark"><BookOpen size={20} /></span><p>データを読み込んでいます…</p></main>;
  if (!week) return <main className="loading"><h1>週次データがまだありません</h1><p>データファイルをご確認ください。</p></main>;

  const leaderMax = 80;
  const risingMax = Math.max(...rising.map((item) => item.change ?? 0), 1);
  const changeOf = (tag: string) => rows.find((item) => item.tag === tag)?.change ?? null;
  const sortLabels = Object.fromEntries(METRICS.map((m) => [m.key, m.label])) as Record<SortKey, string>;
  const currentMetric = METRICS.find((m) => m.key === sortKey) ?? METRICS[0];
  const chooseSort = (key: SortKey) => { setSortKey(key); setVisibleCount(50); };
  // 実際の分布から「60以上・70以上が全体の何%か」を毎週計算して添える（正規分布を仮定しない）
  const allScores = rows.map((item) => item.score);
  const shareAbove = (line: number) => (allScores.length ? (allScores.filter((v) => v >= line).length / allScores.length) * 100 : 0);
  const scoreSpread = `今週は60以上が全タグの${shareAbove(60).toFixed(0)}%、70以上が${shareAbove(70).toFixed(1)}%（${allScores.filter((v) => v >= 70).length}タグ）でした。`;
  const descOf = (key: SortKey) => { const m = METRICS.find((x) => x.key === key) ?? METRICS[0]; return key === 'score' ? `${m.desc}${scoreSpread}` : m.desc; };
  const dirLabel = sortDir === 'desc' ? '大きい順' : '小さい順';
  const DirIcon = sortDir === 'desc' ? ArrowDown : ArrowUp;
  // 表の見出し：別の項目なら大きい順で切り替え、同じ項目をもう一度押すと向きを反転
  const headerSort = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else { setSortKey(key); setSortDir('desc'); }
    setVisibleCount(50);
  };
  const formatters: Record<SortKey, (row: Row) => string> = {
    score: (row) => perThousand(row.score),
    top100Per1000: (row) => perThousand(row.top100Per1000),
    change: (row) => (row.change === null ? '—' : signed(row.change)),
    topReachRate: (row) => opt(row.topReachRate, pct),
    newGenreTop100: (row) => opt(row.newGenreTop100, number.format),
    newWeeklyRanked: (row) => opt(row.newWeeklyRanked, number.format),
    expectedRatio: (row) => (row.expectedRatio === undefined ? '—' : `${row.expectedRatio.toFixed(2)}倍`),
    newWorks30d: (row) => opt(row.newWorks30d, number.format),
    newHitRate: (row) => opt(row.newHitRate, pct),
    newTopReachRate: (row) => (row.newWeeklyRanked === 0 ? '—' : opt(row.newTopReachRate, pct)),
    rankingRate: (row) => pct(row.rankingRate),
    weeklyRanked: (row) => number.format(row.weeklyRanked),
    totalWorks: (row) => number.format(row.totalWorks),
  };
  // 色分け：その週の全タグの中で何%の位置か（中央値＝50%）。赤＝中央値より大きい、青＝小さい
  const COLOR_KEYS: MetricKey[] = ['score', 'top100Per1000', 'expectedRatio', 'topReachRate', 'totalWorks', 'weeklyRanked', 'rankingRate', 'newWorks30d', 'newHitRate', 'newWeeklyRanked', 'newGenreTop100', 'newTopReachRate'];
  const valueOf = (row: Row, key: MetricKey): number | null => {
    if (key === 'newTopReachRate' && row.newWeeklyRanked === 0) return null;
    const v = key === 'change' ? row.change : row[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const sortedByKey = new Map<MetricKey, number[]>(COLOR_KEYS.map((key) => [key, rows.map((row) => valueOf(row, key)).filter((v): v is number => v !== null).sort((a, b) => a - b)]));
  const percentile = (key: MetricKey, v: number) => {
    const xs = sortedByKey.get(key) ?? [];
    if (xs.length === 0) return 0.5;
    let lo = 0; let hi = xs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < v) lo = mid + 1; else hi = mid; }
    let eq = lo; while (eq < xs.length && xs[eq] === v) eq += 1;
    return (lo + (eq - lo) / 2) / xs.length;
  };
  const tint = (key: MetricKey, row: Row): React.CSSProperties | undefined => {
    const v = valueOf(row, key);
    if (v === null) return undefined;
    const t = (percentile(key, v) - 0.5) * 2;
    if (Math.abs(t) < 0.1) return undefined;
    const a = (Math.abs(t) * 0.55).toFixed(2);
    return { background: t > 0 ? `rgba(214,96,77,${a})` : `rgba(67,147,195,${a})` };
  };
  const cell = (key: MetricKey, row: Row, text: string) => <span className="v" style={tint(key, row)}>{text}</span>;
  const sortHeader = (key: SortKey, label: string, className = '') => (
    <th className={`${className} ${sortKey === key ? 'is-sorted' : ''}`} aria-sort={sortKey === key ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => headerSort(key)}>{label}{sortKey === key && <DirIcon size={13} />}</button>
    </th>
  );

  const secClass = (key: string) => `block sec ${openSecs.has(key) ? 'is-open' : 'is-closed'}`;
  const secTitle = (key: string, id: string, title: string, teaser: string) => (
    <h2 id={id}>
      <button type="button" className="sec-toggle" aria-expanded={openSecs.has(key)} onClick={() => toggleSec(key)}>
        <span className="sec-name">{title}</span>
        <ChevronDown size={20} aria-hidden="true" className="sec-chev" />
      </button>
      {!openSecs.has(key) && teaser && <span className="sec-teaser">{teaser}</span>}
    </h2>
  );
  const bestHour = (() => {
    const hs = week.updateTimes?.hours;
    if (!hs) return '';
    const ok = hs.map((c, i) => ({ c, i })).filter(({ c }) => c.n >= 100 && c.exp > 0).sort((a, b) => b.c.top / b.c.exp - a.c.top / a.c.exp)[0];
    return ok ? `いちばん高いのは${ok.i}時台` : '';
  })();

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#top">
            <span className="brand-mark"><BookOpen size={18} strokeWidth={1.8} /></span>
            <span><strong>文庫の栞</strong><small>カクヨム タグトレンド</small></span>
          </a>
          <div className="controls">
            <label className="week-select">
              <span className="sr-only">集計週を選ぶ</span>
              <select value={week.date} onChange={(event) => selectWeek(event.target.value)}>
                {weeks.map((item) => <option key={item.date} value={item.date}>{item.dateLabel}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </label>
            <a className="share" href={shareUrl} target="_blank" rel="noreferrer"><Share2 size={16} /><span>Xでシェア</span></a>
          </div>
        </div>
      </header>

      <main id="top" className="wrap">
        {olderLink && (
          <p className="week-notice" role="status">いちばん新しい {week.dateLabel} の集計を表示しています。<button type="button" onClick={() => selectWeek(olderLink)}>{weeks.find((w) => w.date === olderLink)?.dateLabel ?? olderLink} の集計を見る</button></p>
        )}
        {missingWeek && (
          <p className="week-notice" role="status">{missingWeek} のデータはありません。いちばん新しい {week.dateLabel} の集計を表示しています。<button type="button" onClick={() => setMissingWeek(null)}>閉じる</button></p>
        )}
        <section className="intro">
          <p className="intro-date">{week.dateLabel} 集計<span>第{issueNumber}号</span></p>
          <h1>今週、勢いのある<br className="br-mobile" />タグはどれ？</h1>
          <ul className="facts">
            <li><span>集計したタグ</span><strong>{number.format(week.tags.length)}</strong></li>
            <li><span>比べた週</span><strong className="facts-text">{previous ? previous.dateLabel : 'なし（初回）'}</strong></li>
          </ul>
          <p className="intro-help"><a href="#guide" onClick={() => openSec('guide')}>数字の見かたはページの最後にあります ↓</a></p>
        </section>

        <section className={secClass('picks')} aria-labelledby="picks-title">
          <div className="block-head">
            <div className="head-row">{secTitle('picks', 'picks-title', '今週のおすすめタグ', leaders.map((item) => item.tag).join('・'))}{shareButton(shareLinks.picks)}</div>
            <p>作品数{PICK_MIN_WORKS}以上のタグから、タグ偏差値の高い順に3つ</p>
          </div>
          <ol className="picks">
            {leaders.map((item, index) => {
              const change = changeOf(item.tag);
              return (
                <li className={`pick ${index === 0 ? 'pick-first' : ''}`} key={item.tag}>
                  <div className="pick-top"><span className="pick-rank">{index + 1}位</span>{change !== null && <span className={`chip ${changeClass(change)}`}>前週比 {signed(change)}</span>}</div>
                  <h3>{item.tag}</h3>
                  <p className="pick-value"><strong>{perThousand(item.score)}</strong><span>タグ偏差値</span></p>
                  <div className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, ((item.score - 30) / (leaderMax - 30)) * 100))}%` }} /></div>
                  <dl className="pick-stats">
                    <div><dt>作品数</dt><dd>{number.format(item.totalWorks)}</dd></div>
                    <div><dt>上位100入り</dt><dd>{number.format(item.genreTop100)}</dd></div>
                    <div><dt>/1,000作品</dt><dd>{perThousand(item.top100Per1000)}</dd></div>
                    {item.newGenreTop100 !== undefined && <div><dt>うち新作</dt><dd>{number.format(item.newGenreTop100)}</dd></div>}
                  </dl>
                </li>
              );
            })}
          </ol>
        </section>

        <section className={secClass('rising')} aria-labelledby="rising-title">
          <div className="block-head">
            <div className="head-row">{secTitle('rising', 'rising-title', '先週から伸びたタグ', previous ? (rising.length ? rising.slice(0, 3).map((item) => item.tag).join('・') : 'なし') : '来週の更新から')}{shareButton(shareLinks.rising)}</div>
            <p>{previous ? `${previous.dateLabel}と比べて、タグ偏差値が上がったタグ（作品数${MIN_WORKS_FOR_RISING}以上）` : '前週のデータが入ると表示されます'}</p>
          </div>
          {previous && rising.length > 0 ? (
            <ol className="rising">
              {rising.map((item, index) => (
                <li key={item.tag}>
                  <span className="rising-rank">{index + 1}</span>
                  <span className="rising-tag">{item.tag}</span>
                  <span className="rising-bar" aria-hidden="true"><i style={{ width: `${((item.change ?? 0) / risingMax) * 100}%` }} /></span>
                  <span className="rising-change"><TrendingUp size={16} aria-hidden="true" />{signed(item.change ?? 0)}</span>
                  <span className="rising-now">今週 {perThousand(item.score)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">{previous ? '今週は先週より伸びたタグがありませんでした。' : 'これが最初の集計週のため、比べる前週のデータがまだありません。来週の更新から表示されます。'}</p>
          )}
        </section>

        <section className={secClass('niche')} aria-labelledby="niche-title">
          <div className="block-head">
            <div className="head-row">{secTitle('niche', 'niche-title', '小さいけれど光っているタグ', niche.slice(0, 3).map((item) => item.tag).join('・'))}{shareButton(shareLinks.niche)}</div>
            <p>作品数{NICHE_MIN_WORKS}〜{NICHE_MAX_WORKS - 1}で、上位100入りが{NICHE_MIN_HITS}作以上あるタグを、上位入り / 1,000作品の多い順に。作品が少ないぶん数字は振れやすいので、「これから伸びるかも」の候補としてご覧ください（コンテスト用のタグは除いています）</p>
          </div>
          {niche.length > 0 ? (
            <ol className="rising niche">
              {niche.map((item, index) => (
                <li key={item.tag}>
                  <span className="rising-rank">{index + 1}</span>
                  <span className="rising-tag">{item.tag}</span>
                  <span className="niche-detail">{number.format(item.totalWorks)}作中 {number.format(item.genreTop100)}作が上位入り</span>
                  <span className="niche-value">{perThousand(item.top100Per1000)}<small> / 1,000作品</small></span>
                  <span className="rising-now">偏差値 {perThousand(item.score)}</span>
                </li>
              ))}
            </ol>
          ) : <p className="empty">今週は条件に合うタグがありませんでした。</p>}
        </section>

        <section className={secClass('update')} aria-labelledby="update-title">
          <div className="block-head">
            <div className="head-row">{secTitle('update', 'update-title', '更新した時間帯と上位入り', week.updateTimes ? bestHour : '来週の更新から')}</div>
            <p>ランクイン作品が「いつ更新したか」と「上位に入ったか」を、時刻別と曜日別の2つのグラフで見ます。縦軸は3つから選べます。<b>期待比</b>は、ジャンルの入りやすさから見込まれる上位入りを1.0としたときの倍率で、<b>1.0の線より上</b>なら、その時刻・曜日に更新した作品が見込みより上位に入っています。<b>作品数</b>はその時刻・曜日に更新した作品の数、<b>上位100入り</b>はそのうちジャンル別上位100位に入った作品の数です。</p>
          </div>
          {(week.updateTimes || weekday) ? (() => {
            const ratio = (c: UpdateCell) => (c.exp > 0 ? c.top / c.exp : 0);
            const METRIC_LABEL = { ratio: '期待比', n: '更新した作品数', top: '上位100入りした作品数' } as const;
            const valueOf = (c: UpdateCell) => (utMetric === 'ratio' ? ratio(c) : utMetric === 'n' ? c.n : c.top);
            const showValue = (c: UpdateCell) => (utMetric === 'ratio' ? ratio(c).toFixed(2) : number.format(valueOf(c)));
            const isRatio = utMetric === 'ratio';
            const days = ['月', '火', '水', '木', '金', '土', '日'];
            const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
            const WEEK_COLORS = ['#d6604d', '#2f7d5b', '#4a90c2', '#a39d92'];   // 今週・先週・2週前・3週前
            const WEEK_NAMES = ['今週', '先週', '2週前', '3週前'];
            const hourGroups: RcGroup[] = (week.updateTimes?.hours ?? []).map((c, i) => ({
              label: `${i}時`, showLabel: i % 3 === 0,
              bars: [{ key: `h-${i}`, value: c.n > 0 ? valueOf(c) : null, color: WEEK_COLORS[0], detail: `${i}時台に更新：${number.format(c.n)}作品のうちジャンル別上位100位内${c.top}作（見込み${c.exp.toFixed(1)}作）・期待比${ratio(c).toFixed(2)}` }],
            }));
            const recent = (weekday?.weeks ?? []).slice(-4);              // 古い順
            const newestFirst = [...recent].reverse();
            const colorOf = (w: { weekStart: string }) => WEEK_COLORS[newestFirst.findIndex((x) => x.weekStart === w.weekStart)];
            const nameOf = (w: { weekStart: string }) => `${WEEK_NAMES[newestFirst.findIndex((x) => x.weekStart === w.weekStart)]}（${md(w.weekStart)}〜）`;
            const dayGroups: RcGroup[] = days.map((name, di) => ({
              label: name, showLabel: true,
              bars: newestFirst.map((w) => {
                const d = w.days[di];
                const has = d && d.n > 0;
                return {
                  key: `d-${w.weekStart}-${di}`, value: has ? valueOf(d) : null, color: colorOf(w), partial: has && !d.complete,
                  detail: has ? `${md(d.date)}（${name}）に更新：${number.format(d.n)}作品のうち翌朝にジャンル別上位100位内${d.top}作（見込み${d.exp.toFixed(1)}作）・期待比${ratio(d).toFixed(2)}${d.complete ? '' : '（この日は途中までの記録）'}` : `${md(d?.date ?? w.weekStart)}（${name}）：記録なし`,
                };
              }),
            }));
            const detailOf = (groups: RcGroup[], key: string | null) => groups.flatMap((g) => g.bars).find((b) => b.key === key)?.detail ?? null;
            const best = (() => {
              const list = (week.updateTimes?.hours ?? []).map((c, i) => ({ c, i })).filter(({ c }) => !isRatio || c.n >= 100).sort((x, y) => valueOf(y.c) - valueOf(x.c))[0];
              return list ? `${list.i}時台（${isRatio ? `期待比${showValue(list.c)}` : `${showValue(list.c)}作品`}）` : null;
            })();
            const keyRow = (withPartial: boolean) => (
              <ul className="rc-key">
                <li className="rc-key-axis">縦軸＝{METRIC_LABEL[utMetric]}</li>
                {isRatio && <li className="rc-key-one"><i />1.0＝見込みどおり</li>}
                {withPartial && <li className="rc-key-partial"><i />斜線＝途中までの記録{isRatio ? '' : '（作品数は少なめに出ます）'}</li>}
              </ul>
            );
            return (
              <div className="ut">
                <div className="ut-switch" role="group" aria-label="グラフの縦軸">
                  <span>縦軸</span>
                  <div className="dir-switch">
                    {(['ratio', 'n', 'top'] as const).map((m) => (
                      <button type="button" key={m} className={utMetric === m ? 'is-active' : ''} aria-pressed={utMetric === m} onClick={() => setUtMetric(m)}>{m === 'ratio' ? '期待比' : m === 'n' ? '作品数' : '上位100入り'}</button>
                    ))}
                  </div>
                </div>
                <div className="ut-part">
                  <h3 className="ut-title">時刻別<span>今週の集計／この1週間に更新された全ランクイン作品を、最後に更新した時刻（日本時間）で分けて、{isRatio ? 'ジャンル別上位100位への入りやすさ（期待比）' : utMetric === 'n' ? '作品の数' : 'そのうちジャンル別上位100位に入った作品の数'}を見たもの</span></h3>
                  {week.updateTimes ? (
                    <>
                      {best && <p className="ut-summary">いちばん{isRatio ? '高かった' : '多かった'}のは <b>{best}</b>{isRatio && <small>（100作品以上ある時間帯の中で）</small>}</p>}
                      {keyRow(false)}
                      <RatioChart groups={hourGroups} height={170} picked={utPick} onPick={setUtPick} label={`時刻別の${METRIC_LABEL[utMetric]}`} refLine={isRatio ? 1 : null} />
                      {detailOf(hourGroups, utPick) && <p className="ut-picked" aria-live="polite">{detailOf(hourGroups, utPick)}</p>}
                    </>
                  ) : <p className="ut-soon">この週は時刻別の集計がありません。</p>}
                </div>
                <div className="ut-part">
                  <h3 className="ut-title">曜日別<span>毎朝の記録から／各ジャンル上位300位の作品のうち、{isRatio ? 'その日に更新した作品が翌朝にジャンル別上位100位に入っていた割合（期待比）' : utMetric === 'n' ? 'その日に更新した作品の数' : 'その日に更新して、翌朝にジャンル別上位100位に入っていた作品の数'}</span></h3>
                  {recent.length > 0 ? (
                    <>
                      <ul className="wd-legend">
                        {newestFirst.map((w) => <li key={w.weekStart}><i style={{ backgroundColor: colorOf(w) }} />{nameOf(w)}</li>)}
                      </ul>
                      {keyRow(true)}
                      <RatioChart groups={dayGroups} height={160} picked={wdPick} onPick={setWdPick} label={`曜日別の${METRIC_LABEL[utMetric]}`} refLine={isRatio ? 1 : null} />
                      {detailOf(dayGroups, wdPick) && <p className="ut-picked" aria-live="polite">{detailOf(dayGroups, wdPick)}</p>}
                      <div className="wd-table-wrap">
                        <table className="wd-table">
                          <caption>曜日別の{METRIC_LABEL[utMetric]}（*は途中までの記録）</caption>
                          <thead><tr><th scope="col">週</th>{days.map((name) => <th scope="col" key={name}>{name}</th>)}</tr></thead>
                          <tbody>
                            {newestFirst.map((w) => (
                              <tr key={w.weekStart}>
                                <th scope="row"><i style={{ background: colorOf(w) }} />{WEEK_NAMES[newestFirst.indexOf(w)]}</th>
                                {w.days.map((d, di) => <td key={di} className={d.n > 0 && !d.complete ? 'is-partial' : ''}>{d.n > 0 ? showValue(d) : '—'}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : <p className="ut-soon">曜日別の記録を準備しています。</p>}
                </div>
                <p className="ut-note">棒を押すと、作品数と上位入り数が出ます。その時刻・曜日に更新すれば上位に入れる、という意味ではありません。上位の作品がいつ更新しているか、という「見方のひとつ」としてどうぞ。作品が少ない時刻は数字が大きく振れます。{weekday?.firstObserved ? `毎朝の記録は${md(weekday.firstObserved.slice(0, 10))}から。` : ''}</p>
              </div>
            );
          })() : <p className="empty">更新時刻の集計は、次の週の更新から表示されます。</p>}
        </section>

        <section className={secClass('all')} id="all-tags" aria-labelledby="all-title">
          <div className="block-head">
            {secTitle('all', 'all-title', 'すべてのタグ', `${number.format(rows.length)}タグを並べ替え・検索`)}
            <p>下のボタンか、表の見出しを押すと並べ替えられます</p>
          </div>
          <div className="toolbar">
            <label className="search">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">タグ名で検索</span>
              <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(50); }} placeholder="タグ名で検索（例：ダンジョン）" />
            </label>
          </div>
          <div className="metric-picker">
            <p className="picker-title">並べ替え</p>
            <div className="dir-switch" role="group" aria-label="並べる向き">
              {(['desc', 'asc'] as const).map((d) => (
                <button type="button" key={d} className={sortDir === d ? 'is-active' : ''} aria-pressed={sortDir === d} onClick={() => { setSortDir(d); setVisibleCount(50); }}>
                  {d === 'desc' ? <><ArrowDown size={15} aria-hidden="true" />大きい順</> : <><ArrowUp size={15} aria-hidden="true" />小さい順</>}
                </button>
              ))}
            </div>
            <div className="accordion">
              {METRIC_GROUPS.map((group) => {
                const items = METRICS.filter((m) => m.group === group);
                const open = openGroup === group;
                const selected = items.find((m) => m.key === sortKey);
                return (
                  <div className={`acc-item ${open ? 'is-open' : ''}`} key={group}>
                    <button type="button" className="acc-head" aria-expanded={open} onClick={() => setOpenGroup(open ? null : group)}>
                      <span className="acc-name">{group}</span>
                      {selected && <span className="acc-selected">{selected.label}</span>}
                      <ChevronDown size={18} aria-hidden="true" className="acc-icon" />
                    </button>
                    {open && (
                      <div className="picker-chips">
                        {items.map((m) => (
                          <button type="button" key={m.key} className={`metric-chip ${sortKey === m.key ? 'is-active' : ''}`} aria-pressed={sortKey === m.key} onClick={() => chooseSort(m.key)}>{m.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="picker-now"><strong>いまの並び：{currentMetric.label}の{dirLabel}</strong><p>{descOf(currentMetric.key)}</p></div>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={showSmall} onChange={(event) => { setShowSmall(event.target.checked); setVisibleCount(50); }} />
            <span>作品数{MIN_WORKS_DEFAULT}未満のタグも表示する<small>（作品が少ないと数字が大きく振れやすいため、ふだんは隠しています。検索したときは常に表示）</small></span>
          </label>
          <div className="color-legend" aria-label="色の見かた">
            <span className="lg-label">色の見かた</span>
            <span className="lg-bar" aria-hidden="true" />
            <span className="lg-text"><b className="lg-low">青</b>：その週の全タグの真ん中（中央値）より小さい　<b className="lg-high">赤</b>：大きい　色が濃いほど差が大きい</span>
          </div>
          <p className="result-count">{query ? `「${query}」を含むタグ：` : ''}{number.format(filteredTags.length)}件（{sortLabels[sortKey]}の{dirLabel}）{!showSmall && !query && rows.length > filteredTags.length ? `　※作品数${MIN_WORKS_DEFAULT}未満の${number.format(rows.length - filteredTags.length)}タグは非表示` : ''}</p>
          <div className="table-wrap">
            <table className="tags">
              <thead>
                <tr>
                  <th className="col-rank">順位</th>
                  <th className="col-tag">タグ</th>
                  <th className="col-big" aria-hidden="true" />
                  {sortHeader('score', 'タグ偏差値', 'col-main')}
                  {sortHeader('change', '前週比', 'col-change')}
                  {sortHeader('top100Per1000', '上位入り / 1,000作品')}
                  {sortHeader('expectedRatio', '期待比')}
                  {sortHeader('topReachRate', '上位到達率')}
                  {sortHeader('totalWorks', '作品数')}
                  {sortHeader('weeklyRanked', '今週ランクイン')}
                  {sortHeader('rankingRate', 'ランクイン率')}

                  {sortHeader('newWorks30d', '新作数', 'col-new')}
                  {sortHeader('newHitRate', '新作の上位入り率', 'col-new')}
                  {sortHeader('newWeeklyRanked', '新作ランクイン', 'col-new')}
                  {sortHeader('newGenreTop100', '新作の上位100入り', 'col-new')}
                  {sortHeader('newTopReachRate', '新作の上位到達率', 'col-new')}
                </tr>
              </thead>
              <tbody>
                {filteredTags.slice(0, visibleCount).map((item, index) => (
                  <tr key={item.tag} className={openRows.has(item.tag) ? 'is-open' : ''} onClick={() => toggleRow(item.tag)}>
                    <td className="col-rank">{index + 1}</td>
                    <td className="col-tag"><button type="button" className="row-toggle" aria-expanded={openRows.has(item.tag)} onClick={(event) => { event.stopPropagation(); toggleRow(item.tag); }}>{item.tag}<ChevronDown size={18} aria-hidden="true" className="row-chev" /></button></td>
                    <td className="col-big" aria-hidden="true"><strong>{formatters[sortKey](item)}</strong><small>{sortLabels[sortKey]}</small></td>
                    <td className="col-main" data-l="タグ偏差値">{cell('score', item, perThousand(item.score))}</td>
                    <td className={`col-change ${changeClass(item.change)}`} data-l="前週比">{item.change === null ? (previous ? '新登場' : '—') : signed(item.change)}</td>
                    <td data-l="上位入り / 1,000作品">{cell('top100Per1000', item, perThousand(item.top100Per1000))}</td>
                    <td data-l="期待比">{cell('expectedRatio', item, formatters.expectedRatio(item))}</td>
                    <td data-l="上位到達率">{cell('topReachRate', item, opt(item.topReachRate, pct))}</td>
                    <td data-l="作品数">{cell('totalWorks', item, number.format(item.totalWorks))}</td>
                    <td data-l="今週ランクイン">{cell('weeklyRanked', item, number.format(item.weeklyRanked))}</td>
                    <td data-l="ランクイン率">{cell('rankingRate', item, pct(item.rankingRate))}</td>
                    <td className="col-new" data-l="新作数">{cell('newWorks30d', item, opt(item.newWorks30d, number.format))}</td>
                    <td className="col-new" data-l="新作の上位入り率">{cell('newHitRate', item, opt(item.newHitRate, pct))}</td>
                    <td className="col-new" data-l="新作ランクイン">{cell('newWeeklyRanked', item, opt(item.newWeeklyRanked, number.format))}</td>
                    <td className="col-new" data-l="新作の上位100入り">{cell('newGenreTop100', item, opt(item.newGenreTop100, number.format))}</td>
                    <td className="col-new" data-l="新作の上位到達率">{cell('newTopReachRate', item, item.newWeeklyRanked === 0 ? '—' : opt(item.newTopReachRate, pct))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredTags.length === 0 && <p className="empty">「{query}」を含むタグは見つかりませんでした。別の言葉でお試しください。</p>}
          </div>
          {visibleCount < filteredTags.length && (
            <button type="button" className="more" onClick={() => setVisibleCount((count) => count + 50)}>
              さらに50件を表示（残り{number.format(filteredTags.length - visibleCount)}件）<ArrowDown size={16} />
            </button>
          )}
        </section>

        <section className={secClass('guide')} id="guide" aria-labelledby="guide-title">
          <div className="block-head">{secTitle('guide', 'guide-title', '数字の見かた', 'タグ偏差値などの意味')}<p>順位そのものではなく、タグの規模に対してどれだけ上位に入ったかを見ています</p></div>
          <div className="key-metric">
            <strong>いちばん大事な数字：タグ偏差値</strong>
            <p>{descOf('score')}</p>
          </div>
          {METRIC_GROUPS.map((group) => (
            <div className="defs-group" key={group}>
              <h3>{group}</h3>
              <dl className="defs">
                {METRICS.filter((m) => m.group === group && m.key !== 'score').map((m) => (
                  <div key={m.key}><dt>{m.label}</dt><dd>{m.desc}</dd></div>
                ))}
              </dl>
            </div>
          ))}
          <div className="defs-group">
            <h3>欄の選び方</h3>
            <dl className="defs">
              <div><dt>今週のおすすめタグ</dt><dd>作品数{PICK_MIN_WORKS}以上のタグのうち、タグ偏差値の高い3つです。</dd></div>
              <div><dt>先週から伸びたタグ</dt><dd>作品数{MIN_WORKS_FOR_RISING}以上のタグのうち、タグ偏差値が先週より上がったものです。</dd></div>
              <div><dt>小さいけれど光っているタグ</dt><dd>作品数{NICHE_MIN_WORKS}〜{NICHE_MAX_WORKS - 1}で上位100入りが{NICHE_MIN_HITS}作以上のタグを、ならす前の数字で並べたものです。</dd></div>
            </dl>
          </div>
          <p className="caution"><strong>ご注意</strong>{week.caution}</p>
        </section>
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <p>データ取得日：{week.dateLabel}　<a href="https://kakuyomu.jp/rankings/all/weekly" target="_blank" rel="noreferrer">出典：カクヨム 週間ランキング<ExternalLink size={13} /></a></p>
          <p className="note">本ページはランキングをもとにした独自の集計です。カクヨム公式のランキング・評価ではありません。</p>
        </div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
