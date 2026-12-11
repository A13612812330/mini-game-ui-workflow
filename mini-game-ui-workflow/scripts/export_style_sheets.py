"""Export one contact sheet per style and a page-aligned comparison PNG."""

import argparse
import json
import re
import shutil
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

MARGIN = 28
GAP = 16
LABEL_HEIGHT = 46
HEADER_HEIGHT = 122
MAX_SIDE = 16_384
MAX_PIXELS = 48_000_000
PANEL = "#FFFFFF"
PAPER = "#F5F6F2"
INK = "#202E24"


def read_layout(path):
    layout = json.loads(path.read_text(encoding="utf-8-sig"))
    pages = layout["pages"]
    styles = layout["styles"]
    if not pages or not styles:
        raise ValueError("pages 和 styles 至少各有一项")
    if not all(isinstance(name, str) and name.strip() for name in pages):
        raise ValueError("pages 必须是按页序排列的名称")
    ids = set()
    for style in styles:
        identifier = style["id"]
        if not isinstance(identifier, str) or not re.fullmatch(r"[A-Z][A-Z0-9-]{0,11}", identifier):
            raise ValueError("风格 id 用大写英文字母开头，例如 A、B")
        if identifier in ids:
            raise ValueError(f"重复的风格 id：{identifier}")
        ids.add(identifier)
        if not isinstance(style["name"], str) or not style["name"].strip():
            raise ValueError(f"{identifier} 缺少风格名称")
        files = style["files"]
        if not isinstance(files, list) or len(files) != len(pages):
            raise ValueError(f"{identifier} 的 files 要和 pages 等长，缺图写 null")
        for file in files:
            if file is not None and (not isinstance(file, str) or not file.strip()):
                raise ValueError(f"{identifier} 的图像路径无效")
    return layout


def get_font(size, override):
    if override:
        return ImageFont.truetype(str(override), size)
    for candidate in (
        "C:/Windows/Fonts/msyh.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size)
    raise ValueError("找不到中文字体。请通过 --font 指定一个 TTF、OTF 或 TTC 字体文件")


def label(draw, text, x, y, font, max_width, color=INK):
    if draw.textlength(text, font=font) > max_width:
        suffix = "…"
        while text and draw.textlength(text + suffix, font=font) > max_width:
            text = text[:-1]
        text += suffix
    draw.text((x, y), text, font=font, fill=color)


def sheet_size(pages, styles, tile):
    tile_w, tile_h = tile
    return (MARGIN * 2 + pages * tile_w + (pages - 1) * GAP,
            HEADER_HEIGHT + styles * (LABEL_HEIGHT + tile_h) + (styles - 1) * GAP + MARGIN)


def safe_tile(pages, styles, tile):
    """Use one preview scale for the comparison and all individual style sheets."""
    tile_w, tile_h = tile
    width, height = sheet_size(pages, styles, tile)
    if width <= MAX_SIDE and height <= MAX_SIDE and width * height <= MAX_PIXELS:
        return tile
    minimum = max(120 / tile_w, 120 / tile_h)
    def scaled(scale):
        return max(120, int(tile_w * scale)), max(120, int(tile_h * scale))
    def fits(scale):
        w, h = sheet_size(pages, styles, scaled(scale))
        return w <= MAX_SIDE and h <= MAX_SIDE and w * h <= MAX_PIXELS
    if not fits(minimum):
        raise ValueError("页数或风格数量过多，请分拆套图")
    low, high = minimum, 1.0
    for _ in range(25):
        mid = (low + high) / 2
        if fits(mid):
            low = mid
        else:
            high = mid
    return scaled(low)


def export_sheet(layout, styles, source_dir, target, tile, fonts):
    tile_w, tile_h = tile
    row_h = LABEL_HEIGHT + tile_h
    page_names = layout["pages"]
    width, height = sheet_size(len(page_names), len(styles), tile)
    canvas = Image.new("RGB", (width, height), PAPER)
    draw = ImageDraw.Draw(canvas)
    title_font, body_font = fonts
    heading = layout.get("title") or "游戏 UI 风格对照"
    description = "同列为同一页面 · " + "   ".join(f'{style["id"]} {style["name"]}' for style in styles)
    label(draw, heading, MARGIN, 20, title_font, width - 2 * MARGIN)
    label(draw, description, MARGIN, 75, body_font, width - 2 * MARGIN, "#46534A")

    entries = []
    for row, style in enumerate(styles):
        y = HEADER_HEIGHT + row * (row_h + GAP)
        for index, (page, file) in enumerate(zip(page_names, style["files"]), 1):
            x = MARGIN + (index - 1) * (tile_w + GAP)
            draw.rectangle((x, y, x + tile_w - 1, y + row_h - 1), fill=PANEL)
            label(draw, f'{style["id"]}{index}  {page}', x + 10, y + 9, body_font, tile_w - 20)
            entry = {"id": f'{style["id"]}{index}', "style": style["id"], "page": page,
                     "source": file, "tile": [x, y, tile_w, row_h], "image": None}
            entries.append(entry)
            if file is None:
                draw.text((x + tile_w / 2, y + LABEL_HEIGHT + tile_h / 2), "待补", fill="#607064", font=body_font, anchor="mm")
                continue
            with Image.open(source_dir / file) as source:
                preview = ImageOps.contain(ImageOps.exif_transpose(source).convert("RGBA"), tile, Image.Resampling.LANCZOS)
            position = (x + (tile_w - preview.width) // 2, y + LABEL_HEIGHT + (tile_h - preview.height) // 2)
            canvas.paste(preview, position, preview)
            entry["image"] = [*position, preview.width, preview.height]
    canvas.save(target)
    return {"file": target.name, "size": [width, height], "pages": entries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("layout", type=Path, help="JSON 排版清单")
    parser.add_argument("--out-dir", type=Path, required=True, help="套图输出目录")
    parser.add_argument("--tile-width", type=int, default=415)
    parser.add_argument("--tile-height", type=int, default=780)
    parser.add_argument("--font", type=Path, help="指定中文字体")
    args = parser.parse_args()
    if min(args.tile_width, args.tile_height) < 120:
        parser.error("预览格子的宽和高都须至少为 120 像素")

    try:
        layout = read_layout(args.layout)
        styles = layout["styles"]
        jobs = [(styles, "comparison.png"), *(([style], f'{style["id"]}-sheet.png') for style in styles)]
        targets = [name for _, name in jobs] + ["sheet-index.json"]
        for name in targets:
            target = args.out_dir / name
            if target.exists():
                raise ValueError(f"输出已存在，请选择新的套图目录：{target}")
        for file in {file for style in styles for file in style["files"] if file is not None}:
            with Image.open(args.layout.parent / file) as source:
                source.verify()
        fonts = (get_font(36, args.font), get_font(23, args.font))
        requested = (args.tile_width, args.tile_height)
        tile = safe_tile(len(layout["pages"]), len(styles), requested)
        args.out_dir.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="ui-sheets-", dir=args.out_dir.parent) as staging:
            staging = Path(staging)
            specs = [export_sheet(layout, included, args.layout.parent, staging / name, tile, fonts)
                     for included, name in jobs]
            (staging / "sheet-index.json").write_text(json.dumps({"tile_size": list(tile),
                "requested_tile_size": list(requested), "sheets": specs}, ensure_ascii=False, indent=2), encoding="utf-8")
            args.out_dir.mkdir(parents=True, exist_ok=True)
            published = []
            try:
                for name in targets:
                    target = args.out_dir / name
                    with (staging / name).open("rb") as source, target.open("xb") as output:
                        published.append(target)
                        shutil.copyfileobj(source, output)
            except OSError:
                for target in published:
                    target.unlink(missing_ok=True)
                raise
        for name in targets:
            print(args.out_dir / name)
    except (OSError, KeyError, TypeError, ValueError, Image.DecompressionBombError) as error:
        parser.exit(1, f"套图导出失败：{error}\n")


if __name__ == "__main__":
    main()
