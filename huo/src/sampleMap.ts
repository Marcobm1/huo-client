// An invented, self-contained map for the read-only Atlas conversation.
export const sampleMap="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="280" viewBox="0 0 1000 280">
 <defs>
  <pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse">
   <path d="M64 0H0V64" fill="none" stroke="#f4f3e8" stroke-opacity=".13" stroke-width="1.5"/>
  </pattern>
  <path id="land" d="M-25 -5H688C688 23 651 40 565 48S491 100 438 102S319 87 295 118S383 166 321 204S173 192 147 232S161 280 131 293H-25Z"/>
 </defs>
 <rect width="1000" height="280" fill="#204956"/>
 <g fill="none" stroke="#5d8991" stroke-width="1.3">
  <use href="#land" x="98" y="46"/><use href="#land" x="62" y="32"/><use href="#land" x="32" y="18"/>
 </g>
 <use href="#land" fill="#a5bba4" stroke="#eee2c2" stroke-width="6"/>
 <path d="M0 166Q41 128 147 151T212 94T337 57T484 0" fill="#799981"/>
 <path d="M0 106Q76 73 143 100T149 61T270 0H0Z" fill="#63846f"/>
 <rect width="1000" height="280" fill="url(#grid)"/>
 <path d="M132 202Q164 145 256 177T495 135T736 167" stroke="#f1c768" stroke-width="4" fill="none" stroke-dasharray="9 7"/>
 <g stroke="#fff4d8" stroke-width="5" fill="#c4763b"><circle cx="132" cy="202" r="8"/><circle cx="495" cy="135" r="8"/><circle cx="736" cy="167" r="8"/></g>
 <g fill="#e1edee" font-family="system-ui,sans-serif">
  <text x="692" y="80" font-size="16" letter-spacing="4">NORTH SOUND</text>
  <text x="508" y="166" font-size="17">Harbour</text>
  <text x="750" y="195" font-size="17">East Cape</text>
  <text x="925" y="43" font-size="16">N</text>
  <path d="M932 51L920 91L932 83L944 91Z"/>
 </g>
</svg>`);
