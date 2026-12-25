// Lines from the application converge on the shared layers of a design system.
export function Signal() {
  return (
    <svg aria-hidden="true" viewBox="0 0 540 210" className="pointer-events-none absolute top-1/2 right-0 hidden h-full w-[48%] -translate-y-1/2 md:block">
      <defs>
        <linearGradient id="trace">
          <stop stopColor="#a690ff" stopOpacity="0" />
          <stop offset=".55" stopColor="#9273ff" />
          <stop offset="1" stopColor="#75eaff" stopOpacity=".15" />
        </linearGradient>
        <linearGradient id="glass" x2="1" y2="1">
          <stop stopColor="#b9baff" />
          <stop offset=".42" stopColor="#8060ed" />
          <stop offset="1" stopColor="#322289" />
        </linearGradient>
        <pattern id="mesh" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r=".85" fill="#e2dbff" opacity=".66"/>
        </pattern>
      </defs>
      {Array.from({length: 25}, (_, i) => (
        <path key={i} d={`M0 ${-55+i*13} C130 ${-80+i*16} 180 ${172-i*6} 310 ${78+i*2} S450 ${260-i*13} 550 ${-20+i*12}`}
          stroke="url(#trace)" opacity=".46" fill="none" strokeWidth=".85" />
      ))}
      {[2,1,0].map(i => (
        <g key={i} transform={`translate(300 ${70+i*32}) scale(1 .48) rotate(45)`}>
          <rect x="-78" y="-78" width="156" height="156" rx="21" fill="url(#glass)" stroke="#c9c0ff" strokeWidth="2" opacity={1-i*.16} />
          <rect x="-74" y="-74" width="148" height="148" rx="18" fill="url(#mesh)" />
          <rect className="source-edge" x="-78" y="-78" width="156" height="156" rx="21" fill="none" stroke="white" strokeWidth="3" strokeDasharray="80 530" style={{animationDelay: i*.22+"s"}}/>
        </g>
      ))}
      {[[140,58],[405,135],[197,152],[440,65]].map(([x,y], i) => (
        <g key={i}><circle cx={x} cy={y} r="6" fill="#ad98ff" opacity=".23"/><circle cx={x} cy={y} r="2.4" fill="#ebe6ff"/></g>
      ))}
    </svg>
  )
}
