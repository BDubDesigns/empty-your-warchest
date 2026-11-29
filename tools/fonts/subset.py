"""Subsets a source font to Latin and writes it as woff2 for public/fonts/.

The source packs live outside the repo (../empty-your-warchest-assets/). Needs fontTools and
brotli (pip install fonttools==4.55.3 brotli==1.1.0, in a venv). Run with -I so nothing from the
current directory is imported:

    python -I tools/fonts/subset.py \
        "../empty-your-warchest-assets/google-fonts-cinzel/Cinzel[wght].ttf" \
        public/fonts/cinzel/cinzel-latin.woff2

Keeps the variable weight axis, so one file covers every weight the CSS asks for.
"""

import sys

from fontTools import subset

# Google Fonts' "latin" range: Basic Latin, Latin-1, the common punctuation and symbols.
LATIN = (
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,"
    "U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
)


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("usage: subset.py <source.ttf> <out.woff2>")
    source, out = sys.argv[1], sys.argv[2]
    subset.main(
        [
            source,
            f"--unicodes={LATIN}",
            "--flavor=woff2",
            "--layout-features=*",
            "--name-IDs=*",
            f"--output-file={out}",
        ]
    )


if __name__ == "__main__":
    main()
