// Chromium may serialize a token as oklch or color(srgb ...). Sample that
// one CSS color into sRGB for the shell's #rrggbb contract.
export function hex(css:string){
  const pixel=document.createElement("canvas");
  pixel.width=pixel.height=1;
  const ctx=pixel.getContext("2d");
  if(!ctx || !CSS.supports("color",css))return;
  ctx.fillStyle=css;
  ctx.fillRect(0,0,1,1);
  const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
  if(a===255)return "#"+[r,g,b].map(n=>n.toString(16).padStart(2,"0")).join("");
}
