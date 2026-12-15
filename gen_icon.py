#!/usr/bin/env python3
"""앱 아이콘 생성 (r1.3 현장 고대비형: 차콜 배경 + 안전 앰버 카메라 + 검사 체크)
maskable 대응: 핵심 그림은 중앙 64% 안에 배치.
사용: python3 gen_icon.py  → icon-192.png, icon-512.png
"""
from PIL import Image, ImageDraw

CHARCOAL = (31, 37, 45)     # #1F252D
AMBER    = (245, 164, 0)    # #F5A400
WHITE    = (255, 255, 255)

def draw(size):
    S = size * 4                      # 4배로 그려서 축소(안티앨리어싱)
    u = S / 100                       # 100 단위 좌표계
    im = Image.new('RGB', (S, S), CHARCOAL)
    d = ImageDraw.Draw(im)
    r = lambda *v: [x * u for x in v]
    # 카메라 몸체 + 셔터 돌출부
    d.rounded_rectangle(r(37, 25, 63, 36), radius=3 * u, fill=AMBER)
    d.rounded_rectangle(r(20, 31, 80, 74), radius=9 * u, fill=AMBER)
    # 렌즈 (차콜 링 → 흰 체크)
    d.ellipse(r(34, 37, 66, 69), fill=CHARCOAL)
    d.ellipse(r(38.5, 41.5, 61.5, 64.5), fill=AMBER)
    d.ellipse(r(41.5, 44.5, 58.5, 61.5), fill=CHARCOAL)
    d.line(r(44.5, 53.5, 48.5, 57.5, 55.5, 49), fill=WHITE, width=int(3.2 * u), joint='curve')
    # 플래시 점
    d.ellipse(r(70, 37, 75, 42), fill=CHARCOAL)
    return im.resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    for s in (192, 512):
        draw(s).save(f'icon-{s}.png')
        print(f'icon-{s}.png 생성')
