import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, BookOpen, ChevronDown, ExternalLink, Search, Share2, TrendingUp } from 'lucide-react';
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
};
type Week = {
  date: string;
  dateLabel: string;
  source: string;
  definitions: Record<string, string>;
  recommendationRule: string;
  caution: string;
  recommendations: Tag[];
  tags: Tag[];
};

type Scored = Tag & { score: number };
type Row = Scored & { change: number | null };
type SortKey = 'score' | 'top100Per1000' | 'change' | 'topReachRate' | 'newGenreTop100' | 'newWeeklyRanked' | 'newTopReachRate' | 'rankingRate' | 'weeklyRanked' | 'totalWorks';
const MIN_WORKS_FOR_RISING = 300;
const MIN_WORKS_DEFAULT = 100;

// タグ偏差値：全タグの平均を50、標準偏差を10とした点数。
// ①上位100入り数 ÷ 作品数（実力）と ②新作の上位100入り数 ÷ 作品数（勢い）を半分ずつ合わせる。
// 作品数の少ないタグは数字が暴れやすいので、作品数 PRIOR_WORKS 作ぶんの「平均的な作品」を足して落ち着かせる。
const PRIOR_WORKS = 300;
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
const computeScores = (tags: Tag[]) => {
  const map = new Map<string, number>();
  if (tags.length === 0) return map;
  const sum = (f: (t: Tag) => number) => tags.reduce((a, t) => a + f(t), 0);
  const works = sum((t) => t.totalWorks) || 1;
  const rate = (hits: number, total: number, avg: number) => Math.log((hits + PRIOR_WORKS * avg) / (total + PRIOR_WORKS));
  const avgTop = sum((t) => t.genreTop100) / works;
  const strength = standardize(tags.map((t) => rate(t.genreTop100, t.totalWorks, avgTop)));
  const hasNew = tags.every((t) => typeof t.newGenreTop100 === 'number');
  let combined = strength;
  if (hasNew) {
    const avgNew = sum((t) => t.newGenreTop100 ?? 0) / works;
    const momentum = standardize(tags.map((t) => rate(t.newGenreTop100 ?? 0, t.totalWorks, avgNew)));
    combined = strength.map((v, i) => (v + momentum[i]) / 2);
  }
  standardize(combined).forEach((z, i) => map.set(tags[i].tag, 50 + 10 * z));
  return map;
};
// 公開ページのURL（Xで共有するリンク）。空のときは開いているページのURLを使う
const SITE_URL = 'https://youxiangt651-tech.github.io/bunko-shiori/';
const weekFromLocation = () => {
  const hash = window.location.hash.match(/^#week-(\d{4}-\d{2}-\d{2})$/);
  return hash?.[1] ?? new URLSearchParams(window.location.search).get('week');
};
const number = new Intl.NumberFormat('ja-JP');
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const opt = (value: number | undefined, format: (v: number) => string) => (value === undefined || value === null ? '—' : format(value));
const perThousand = (value: number) => value.toFixed(1);
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)}`;
const changeClass = (value: number | null) => (value === null ? 'change-none' : value > 0 ? 'change-up' : value < 0 ? 'change-down' : 'change-flat');

function App() {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [visibleCount, setVisibleCount] = useState(50);
  const [showSmall, setShowSmall] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/weeks.json`)
      .then((response) => {
        if (!response.ok) throw new Error('週次データを読み込めませんでした');
        return response.json() as Promise<Week[]>;
      })
      .then((data) => {
        const ordered = [...data].sort((a, b) => b.date.localeCompare(a.date));
        setWeeks(ordered);
        const fromUrl = weekFromLocation();
        const initial = ordered.find((week) => week.date === fromUrl) ?? ordered[0];
        if (initial) setSelected(initial.date);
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
  const leaders = useMemo<Scored[]>(
    () => (week?.recommendations ?? [])
      .map((item) => ({ ...item, score: scores.get(item.tag) ?? 50 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3),
    [week, scores],
  );

  // 前週比：タグ偏差値の差。前週にないタグは null
  const rows = useMemo<Row[]>(() => {
    if (!week) return [];
    return week.tags.map((item) => {
      const score = scores.get(item.tag) ?? 50;
      const old = prevScores.get(item.tag);
      return { ...item, score, change: old === undefined ? null : score - old };
    });
  }, [week, scores, prevScores]);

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
    const value = (item: Row) => (sortKey === 'change' ? item.change ?? -Infinity : item[sortKey] ?? -Infinity);
    return rows
      .filter((item) => showSmall || normalized || item.totalWorks >= MIN_WORKS_DEFAULT)
      .filter((item) => !normalized || item.tag.toLocaleLowerCase('ja-JP').includes(normalized))
      .sort((a, b) => value(b) - value(a) || a.tag.localeCompare(b.tag, 'ja'));
  }, [rows, query, sortKey, showSmall]);

  const selectWeek = (date: string) => {
    setSelected(date);
    setVisibleCount(50);
    try { window.history.replaceState(null, '', `#week-${date}`); } catch { /* 表示には影響なし */ }
  };

  useEffect(() => {
    const onHash = () => { const date = weekFromLocation(); if (date && weeks.some((w) => w.date === date)) setSelected(date); };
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
    const url = `${base}#week-${week.date}`;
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
  const sortLabels: Record<SortKey, string> = {
    score: 'タグ偏差値',
    top100Per1000: '上位入り / 1,000作品',
    change: '前週比（偏差値）',
    topReachRate: '上位到達率',
    newGenreTop100: '新作の上位100入り',
    newWeeklyRanked: '新作ランクイン',
    newTopReachRate: '新作の上位到達率',
    rankingRate: 'ランクイン率',
    weeklyRanked: '今週ランクイン数',
    totalWorks: '作品数',
  };
  const formatters: Record<SortKey, (row: Row) => string> = {
    score: (row) => perThousand(row.score),
    top100Per1000: (row) => perThousand(row.top100Per1000),
    change: (row) => (row.change === null ? '—' : signed(row.change)),
    topReachRate: (row) => opt(row.topReachRate, pct),
    newGenreTop100: (row) => opt(row.newGenreTop100, number.format),
    newWeeklyRanked: (row) => opt(row.newWeeklyRanked, number.format),
    newTopReachRate: (row) => (row.newWeeklyRanked === 0 ? '—' : opt(row.newTopReachRate, pct)),
    rankingRate: (row) => pct(row.rankingRate),
    weeklyRanked: (row) => number.format(row.weeklyRanked),
    totalWorks: (row) => number.format(row.totalWorks),
  };
  const sortHeader = (key: SortKey, label: string, className = '') => (
    <th className={`${className} ${sortKey === key ? 'is-sorted' : ''}`} aria-sort={sortKey === key ? 'descending' : 'none'}>
      <button type="button" onClick={() => { setSortKey(key); setVisibleCount(50); }}>{label}{sortKey === key && <ArrowDown size={13} />}</button>
    </th>
  );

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
        <section className="intro">
          <p className="intro-date">{week.dateLabel} 集計<span>第{issueNumber}号</span></p>
          <h1>今週、勢いのある<br className="br-mobile" />タグはどれ？</h1>
          <div className="key-metric">
            <strong>この表の見かた</strong>
            <p>主な数字は<b>「タグ偏差値」</b>です。テストの偏差値と同じで、<b>50が全タグの平均、60なら上位およそ16%、70を超えれば上位2%ほどのトップクラス</b>です。作品数のわりにランキング上位へ入った割合（実力）と、新作が上位に入った割合（勢い）を半分ずつ合わせて出しています。</p>
          </div>
          <ul className="facts">
            <li><span>集計したタグ</span><strong>{number.format(week.tags.length)}</strong></li>
            <li><span>おすすめの候補</span><strong>{number.format(week.recommendations.length)}</strong></li>
            <li><span>比べた週</span><strong className="facts-text">{previous ? previous.dateLabel : 'なし（初回）'}</strong></li>
          </ul>
        </section>

        <section className="block" aria-labelledby="picks-title">
          <div className="block-head">
            <div className="head-row"><h2 id="picks-title">今週のおすすめタグ</h2>{shareButton(shareLinks.picks)}</div>
            <p>{week.recommendationRule}のタグから、タグ偏差値の高い順</p>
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

        <section className="block" aria-labelledby="rising-title">
          <div className="block-head">
            <div className="head-row"><h2 id="rising-title">先週から伸びたタグ</h2>{shareButton(shareLinks.rising)}</div>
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

        <section className="block" aria-labelledby="niche-title">
          <div className="block-head">
            <div className="head-row"><h2 id="niche-title">小さいけれど光っているタグ</h2>{shareButton(shareLinks.niche)}</div>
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

        <section className="block" id="all-tags" aria-labelledby="all-title">
          <div className="block-head">
            <h2 id="all-title">すべてのタグ</h2>
            <p>並び順の切り替えや表の見出しで、大きい順に並べ替えられます</p>
          </div>
          <div className="toolbar">
            <label className="search">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">タグ名で検索</span>
              <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(50); }} placeholder="タグ名で検索（例：ダンジョン）" />
            </label>
            <label className="sort">
              <span>並び順</span>
              <select value={sortKey} onChange={(event) => { setSortKey(event.target.value as SortKey); setVisibleCount(50); }}>
                {(Object.keys(sortLabels) as SortKey[]).map((key) => <option key={key} value={key}>{sortLabels[key]}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </label>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={showSmall} onChange={(event) => { setShowSmall(event.target.checked); setVisibleCount(50); }} />
            <span>作品数{MIN_WORKS_DEFAULT}未満のタグも表示する<small>（作品が少ないと数字が大きく振れやすいため、ふだんは隠しています。検索したときは常に表示）</small></span>
          </label>
          <p className="result-count">{query ? `「${query}」を含むタグ：` : ''}{number.format(filteredTags.length)}件（{sortLabels[sortKey]}の大きい順）</p>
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
                  {sortHeader('totalWorks', '作品数')}
                  {sortHeader('weeklyRanked', '今週ランクイン')}
                  {sortHeader('rankingRate', 'ランクイン率')}
                  {sortHeader('topReachRate', '上位到達率')}
                  {sortHeader('newWeeklyRanked', '新作ランクイン', 'col-new')}
                  {sortHeader('newGenreTop100', '新作の上位100入り', 'col-new')}
                  {sortHeader('newTopReachRate', '新作の上位到達率', 'col-new')}
                </tr>
              </thead>
              <tbody>
                {filteredTags.slice(0, visibleCount).map((item, index) => (
                  <tr key={item.tag}>
                    <td className="col-rank">{index + 1}</td>
                    <td className="col-tag">{item.tag}</td>
                    <td className="col-big" aria-hidden="true"><strong>{formatters[sortKey](item)}</strong><small>{sortLabels[sortKey]}</small></td>
                    <td className="col-main" data-l="タグ偏差値">{perThousand(item.score)}</td>
                    <td className={`col-change ${changeClass(item.change)}`} data-l="前週比">{item.change === null ? (previous ? '新登場' : '—') : signed(item.change)}</td>
                    <td data-l="上位入り / 1,000作品">{perThousand(item.top100Per1000)}</td>
                    <td data-l="作品数">{number.format(item.totalWorks)}</td>
                    <td data-l="今週ランクイン">{number.format(item.weeklyRanked)}</td>
                    <td data-l="ランクイン率">{pct(item.rankingRate)}</td>
                    <td data-l="上位到達率">{opt(item.topReachRate, pct)}</td>
                    <td className="col-new" data-l="新作ランクイン">{opt(item.newWeeklyRanked, number.format)}</td>
                    <td className="col-new" data-l="新作の上位100入り">{opt(item.newGenreTop100, number.format)}</td>
                    <td className="col-new" data-l="新作の上位到達率">{item.newWeeklyRanked === 0 ? '—' : opt(item.newTopReachRate, pct)}</td>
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

        <section className="block" aria-labelledby="method-title">
          <div className="block-head"><h2 id="method-title">数字の意味</h2><p>順位そのものではなく、タグの規模に対する結果を見ています</p></div>
          <dl className="defs">
            {Object.entries(week.definitions).map(([title, definition]) => (
              <div key={title}><dt>{title}</dt><dd>{definition}</dd></div>
            ))}
            <div><dt>タグ偏差値</dt><dd>「上位100入り数 ÷ 作品数」と「新作の上位100入り数 ÷ 作品数」を、全タグの中での位置に直して半分ずつ合わせ、平均50・標準偏差10の点数にしたもの。作品数の少ないタグは数字が大きく振れやすいため、{PRIOR_WORKS}作ぶんの平均的な作品を足してならしています</dd></div>
            <div><dt>前週比</dt><dd>タグ偏差値の、前の週との差</dd></div>
          </dl>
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
