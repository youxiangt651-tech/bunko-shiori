#!/usr/bin/env python3
"""Import a Kakuyomu weekly Excel workbook into public/data/weeks.json.
Usage: python3 scripts/import_week.py path/to/weekly.xlsx
"""
import json
import re
import sys
from datetime import date
from pathlib import Path
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "data" / "weeks.json"


def read_sheet_rows(sheet):
    items = []
    for row in sheet.iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        tag, total, weekly, top100 = row[:4]
        total, weekly, top100 = int(total or 0), int(weekly or 0), int(top100 or 0)
        item = {
            "tag": str(tag),
            "totalWorks": total,
            "weeklyRanked": weekly,
            "genreTop100": top100,
            "rankingRate": weekly / total if total else 0,
            "top100Per1000": top100 / total * 1000 if total else 0,
            "topReachRate": top100 / weekly if weekly else 0,
        }
        # 5・6列目があれば「新作ランクイン数」「新作上位100入り数」として読む
        if len(row) >= 6 and isinstance(row[4], (int, float)) and isinstance(row[5], (int, float)):
            new_weekly, new_top = int(row[4] or 0), int(row[5] or 0)
            item.update({
                "newWeeklyRanked": new_weekly,
                "newGenreTop100": new_top,
                "newTopReachRate": new_top / new_weekly if new_weekly else 0,
            })
        items.append(item)
    return items


def main():
    if len(sys.argv) != 2:
        raise SystemExit("使い方: python3 scripts/import_week.py path/to/weekly.xlsx")
    source = Path(sys.argv[1]).expanduser().resolve()
    if not source.is_file():
        raise SystemExit(f"ファイルが見つかりません: {source}")

    workbook = load_workbook(source, data_only=True, read_only=True)
    required = {"おすすめタグ", "全タグ", "説明"}
    if not required.issubset(workbook.sheetnames):
        raise SystemExit(f"必要なシートがありません。必要: {', '.join(sorted(required))}")
    descriptions = {
        str(row[0]): str(row[1])
        for row in workbook["説明"].iter_rows(min_row=2, values_only=True)
        if row[0]
    }
    found = re.search(r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日", descriptions.get("取得日", ""))
    if not found:
        raise SystemExit("説明シートの『取得日』から日付を読み取れませんでした")
    iso_date = date(int(found[1]), int(found[2]), int(found[3])).isoformat()
    week = {
        "date": iso_date,
        "dateLabel": f"{found[1]}年{int(found[2])}月{int(found[3])}日",
        "source": descriptions.get("出典", ""),
        "definitions": {
            key: descriptions.get(key, "")
            for key in ("総作品数", "今週ランクイン数", "ジャンル上位100入り数", "ランクイン率", "上位入り/1000作品")
        },
        "recommendationRule": descriptions.get("おすすめタグの条件", ""),
        "caution": descriptions.get("注意", ""),
        "recommendations": read_sheet_rows(workbook["おすすめタグ"]),
        "tags": read_sheet_rows(workbook["全タグ"]),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    try:
        weeks = json.loads(OUT.read_text(encoding="utf-8"))
    except FileNotFoundError:
        weeks = []
    weeks = [entry for entry in weeks if entry.get("date") != iso_date]
    weeks.append(week)
    weeks.sort(key=lambda entry: entry["date"], reverse=True)
    OUT.write_text(json.dumps(weeks, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{week['dateLabel']} を取り込みました。{len(week['recommendations'])}件のおすすめ、{len(week['tags'])}件の全タグを保存しました。")
    print(f"保存先: {OUT}")


if __name__ == "__main__":
    main()
