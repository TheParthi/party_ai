/** Hills in the rain, from the far ones to the near ones. */
const HILLS = [
  {
    fill: '#2f7a5c',
    d: 'M0 330 C140 270 230 300 340 250 C450 200 520 260 640 230 C780 195 860 265 980 235 C1100 205 1180 250 1280 215 V720 H0 Z',
  },
  {
    fill: '#235f47',
    d: 'M0 410 C120 380 200 330 330 360 C470 392 540 320 680 340 C830 362 900 300 1030 335 C1140 365 1210 330 1280 345 V720 H0 Z',
  },
  {
    fill: '#1a4b38',
    d: 'M0 470 C160 430 260 500 400 465 C560 425 640 480 780 450 C930 418 1040 490 1280 430 V720 H0 Z',
  },
  {
    fill: '#113829',
    d: 'M0 560 C180 520 300 585 470 555 C650 523 760 590 930 560 C1080 533 1180 575 1280 550 V720 H0 Z',
  },
  { fill: '#0a271c', d: 'M0 650 C200 620 380 672 620 645 C860 618 1040 668 1280 640 V720 H0 Z' },
]

export function Wallpaper() {
  return (
    <svg aria-hidden viewBox="0 0 1280 720" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c6b54" />
          <stop offset="0.5" stopColor="#5fa583" />
        </linearGradient>
        <pattern id="rain" width="170" height="210" patternUnits="userSpaceOnUse" patternTransform="rotate(9)">
          <path
            d="M12 8v46M47 96v34M71 22v28M98 140v52M126 60v38M151 172v26M33 168v30"
            stroke="#dfe9db"
            strokeWidth="1"
            opacity="0.24"
          />
        </pattern>
      </defs>
      <rect width="1280" height="720" fill="url(#sky)" />
      {HILLS.map((hill) => (
        <path key={hill.fill} {...hill} />
      ))}
      <rect width="1280" height="720" fill="url(#rain)" />
    </svg>
  )
}
