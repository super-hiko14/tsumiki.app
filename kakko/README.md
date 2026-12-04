# かっこ・スラッシュ用フォント

日本語の文の中で `( ) / [ ]` が漢字やかなより下がって見えるのをそろえるためのフォントです(v1.27.0)。

- アプリで選べる日本語フォント(Google Fonts のもの)から `( ) / [ ]` の5文字だけを取り出し、
  それぞれの文字の上下のまん中が、そのフォントの漢字の上下のまん中に来るように持ち上げています。
- `index.html` の `@font-face`(`Tsumiki Kakko …`)で `unicode-range` を5文字にしぼって読み込み、
  日本語表示のときだけ、本文のフォントの前に置きます(`applyFonts`)。
- 元のフォントと同じ SIL Open Font License 1.1 です(Zen Kaku Gothic Antique / Zen Maru Gothic: Yoshimichi Ohira、
  Klee One: Fontworks、BIZ UDPGothic: Type Bank / Morisawa、Noto Sans JP: Google、Sawarabi Gothic: mshio、Hina Mincho: Satsuyako)。
- 作り直すときは `build.py` を使います。
