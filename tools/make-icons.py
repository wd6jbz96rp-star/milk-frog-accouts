#!/usr/bin/env python3
"""生成每日记账的网页 / 桌面 / Android 图标（Pillow）。

运行：
    python3 tools/make-icons.py
如果本机没有 Pillow，可使用 DSH 自带的 Python：
    <带 Pillow 的 python> tools/make-icons.py
"""

import os
import shutil
import subprocess

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, "icons")
BUILD_DIR = os.path.join(ROOT, "build")
DESKTOP_BUILD = os.path.join(ROOT, "desktop", "build")
ANDROID_RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

TOP_COLOR = (79, 140, 255)
BOTTOM_COLOR = (47, 111, 235)


def gradient_square(size):
    img = Image.new("RGB", (size, size), TOP_COLOR)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        color = tuple(round(TOP_COLOR[i] + (BOTTOM_COLOR[i] - TOP_COLOR[i]) * t) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return img


def rounded(img, radius):
    size = img.size[0]
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * scale - 1, size * scale - 1], radius=radius * scale, fill=255
    )
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def circular(img):
    size = img.size[0]
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size * scale - 1, size * scale - 1], fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def load_font(px):
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial Unicode.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, px)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=px)
    except TypeError:
        return ImageFont.load_default()


def render(size, maskable=False):
    img = gradient_square(size).convert("RGBA")
    draw = ImageDraw.Draw(img)

    # 背景装饰圆环
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ring_draw = ImageDraw.Draw(ring)
    pad = int(size * 0.18)
    ring_draw.ellipse(
        [pad, pad, size - pad, size - pad],
        outline=(255, 255, 255, 28),
        width=max(2, int(size * 0.035)),
    )
    img = Image.alpha_composite(img, ring)
    draw = ImageDraw.Draw(img)

    # 中央 ¥ 符号
    ratio = 0.46 if maskable else 0.52
    font = load_font(int(size * ratio))
    text = "¥"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = (size - tw) / 2 - bbox[0]
    y = (size - th) / 2 - bbox[1] - size * 0.01

    # 轻微阴影提升层次
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).text(
        (x + size * 0.008, y + size * 0.012), text, font=font, fill=(20, 45, 100, 70)
    )
    img = Image.alpha_composite(img, shadow)
    draw = ImageDraw.Draw(img)
    draw.text((x, y), text, font=font, fill=(255, 255, 255, 255))

    # 底部三个小圆点，象征每日记录
    dot_r = max(2, int(size * 0.018))
    gap = int(size * 0.055)
    cy = int(size * 0.775) if not maskable else int(size * 0.745)
    cx = size // 2
    for offset in (-gap, 0, gap):
        alpha = 200 if offset == 0 else 110
        draw.ellipse(
            [cx + offset - dot_r, cy - dot_r, cx + offset + dot_r, cy + dot_r],
            fill=(255, 255, 255, alpha),
        )

    if maskable:
        return img
    return rounded(img, int(size * 0.22))


def render_foreground(size):
    """Android 自适应图标前景：透明背景 + 安全区内居中的 ¥ 与圆点。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(size * 0.17)
    draw.ellipse(
        [pad, pad, size - pad, size - pad],
        outline=(255, 255, 255, 30),
        width=max(2, int(size * 0.02)),
    )

    font = load_font(int(size * 0.34))
    text = "¥"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = (size - tw) / 2 - bbox[0]
    y = size * 0.43 - th / 2 - bbox[1]
    draw.text((x, y), text, font=font, fill=(255, 255, 255, 255))

    dot_r = max(2, int(size * 0.014))
    gap = int(size * 0.04)
    cy = int(size * 0.69)
    for offset in (-gap, 0, gap):
        alpha = 210 if offset == 0 else 120
        draw.ellipse(
            [size / 2 + offset - dot_r, cy - dot_r, size / 2 + offset + dot_r, cy + dot_r],
            fill=(255, 255, 255, alpha),
        )
    return img


def write_png(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "PNG")
    print("wrote", path)


def build_web_icons():
    write_png(render(192), os.path.join(ICONS_DIR, "icon-192.png"))
    write_png(render(512), os.path.join(ICONS_DIR, "icon-512.png"))
    write_png(render(512, maskable=True), os.path.join(ICONS_DIR, "icon-maskable-512.png"))


def build_desktop_icons():
    base = render(1024)
    write_png(base, os.path.join(BUILD_DIR, "icon.png"))
    desktop_png = os.path.join(DESKTOP_BUILD, "icon.png")
    write_png(base, desktop_png)

    # Windows .ico
    ico_path = os.path.join(DESKTOP_BUILD, "icon.ico")
    base.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("wrote", ico_path)

    # macOS .icns
    iconset = os.path.join(BUILD_DIR, "icon.iconset")
    if os.path.isdir(iconset):
        shutil.rmtree(iconset)
    os.makedirs(iconset, exist_ok=True)
    mapping = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024),
    ]
    for name, size in mapping:
        render(size).save(os.path.join(iconset, name), "PNG")
    icns_path = os.path.join(DESKTOP_BUILD, "icon.icns")
    if shutil.which("iconutil"):
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", icns_path], check=True)
        print("wrote", icns_path)
    else:
        print("跳过 .icns：当前系统没有 iconutil")


def build_android_icons():
    densities = [
        ("mdpi", 48, 108),
        ("hdpi", 72, 162),
        ("xhdpi", 96, 216),
        ("xxhdpi", 144, 324),
        ("xxxhdpi", 192, 432),
    ]
    for density, legacy, foreground in densities:
        folder = os.path.join(ANDROID_RES, "mipmap-" + density)
        square = render(legacy)
        write_png(square, os.path.join(folder, "ic_launcher.png"))
        write_png(circular(render(legacy)), os.path.join(folder, "ic_launcher_round.png"))
        write_png(render_foreground(foreground), os.path.join(folder, "ic_launcher_foreground.png"))


def main():
    os.makedirs(ICONS_DIR, exist_ok=True)
    os.makedirs(BUILD_DIR, exist_ok=True)
    os.makedirs(DESKTOP_BUILD, exist_ok=True)
    build_web_icons()
    build_desktop_icons()
    build_android_icons()


if __name__ == "__main__":
    main()
