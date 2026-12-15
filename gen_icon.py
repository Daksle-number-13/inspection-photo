#!/usr/bin/env python3
"""앱 아이콘 생성 (DAKSLE 사양서 v1.0: 먹색 바탕 + 노란 단색 그림 1개, 플랫)
maskable 대응: 핵심 그림은 중앙 64% 안에 배치.
사용: python3 gen_icon.py  → icon-192.png, icon-512.png
"""
from PIL import Image, ImageDraw

CHARCOAL = (26, 28, 32)     # 먹색 #1A1C20
AMBER    = (255, 214, 10)   # DAKSLE 노랑 #FFD60A

def draw(size):
    S = size * 4                      # 4배로 그려서 축소(안티앨리어싱)
    u = S / 100                       # 100 단위 좌표계
    im = Image.new('RGB', (S, S), CHARCOAL)
    d = ImageDraw.Draw(im)
    r = lambda *v: [x * u for x in v]
    # 카메라 몸체 + 셔터 돌출부
    d.rounded_rectangle(r(37, 25, 63, 36), radius=3 * u, fill=AMBER)
    d.rounded_rectangle(r(20, 31, 80, 74), radius=9 * u, fill=AMBER)
    # 렌즈: 먹색으로 뚫고 안에 노란 체크(검사 합격) — 노랑 단색 유지
    d.ellipse(r(35, 38, 65, 68), fill=CHARCOAL)
    d.line(r(42.5, 53.5, 48, 59, 58, 47.5), fill=AMBER, width=int(4.2 * u), joint='curve')
    # 플래시 점
    d.ellipse(r(70, 37, 75, 42), fill=CHARCOAL)
    return im.resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    for s in (192, 512):
        draw(s).save(f'icon-{s}.png')
        print(f'icon-{s}.png 생성')
