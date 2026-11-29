// Positions and texture coordinates are in the same 1254-unit rest space in both clients.
function buildSkin(layer, atlas) {
  const [x,y,w,h] = layer.rect, [u,v] = layer.atlas;
  const vertices = layer.vertices;
  const uv = new Float32Array(vertices.flatMap(([px,py]) => [(px-x+u)/atlas.width,(py-y+v)/atlas.height]));
  const indices = [];
  for (let i=0; i<vertices.length-layer.cols; i++) {
    if ((i+1)%layer.cols === 0) continue;
    indices.push(i,i+1,i+layer.cols, i+1,i+layer.cols+1,i+layer.cols);
  }
  return { ...layer, uv, indices:new Uint16Array(indices), positions:new Float32Array(vertices.length*2) };
}

function deform(skin, matrices) {
  const out=skin.positions;
  for (let i=0;i<skin.vertices.length;i++) {
    const [x,y,a,b,w]=skin.vertices[i], m=matrices[a], n=matrices[b];
    const ax=m[0]*x+m[2]*y+m[4], ay=m[1]*x+m[3]*y+m[5];
    out[2*i]=ax+w*(n[0]*x+n[2]*y+n[4]-ax);
    out[2*i+1]=ay+w*(n[1]*x+n[3]*y+n[5]-ay);
  }
}

function gpuSkin(canvas, atlas, layers) {
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:false,stencil:false,premultipliedAlpha:true});
  if (!gl) return null;
  const program=gl.createProgram();
  for (const [kind,code] of [
    [gl.VERTEX_SHADER,'attribute vec2 p,uv; varying vec2 tex; void main(){tex=uv;gl_Position=vec4(p/627.0*vec2(1.,-1.)+vec2(-1.,1.),0.,1.);}'],
    [gl.FRAGMENT_SHADER,'precision mediump float; varying vec2 tex; uniform sampler2D atlas; void main(){gl_FragColor=texture2D(atlas,tex);}']
  ]) {
    const shader=gl.createShader(kind);gl.shaderSource(shader,code);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas);
  for (const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
  for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
  gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const p=gl.getAttribLocation(program,'p'), uv=gl.getAttribLocation(program,'uv');
  gl.enableVertexAttribArray(p);gl.enableVertexAttribArray(uv);
  function buffer(type,data,usage) {
    const handle=gl.createBuffer();gl.bindBuffer(type,handle);gl.bufferData(type,data,usage);return handle;
  }
  const parts=layers.map(l=>({
    p:buffer(gl.ARRAY_BUFFER,l.positions.byteLength,gl.DYNAMIC_DRAW),
    uv:buffer(gl.ARRAY_BUFFER,l.uv,gl.STATIC_DRAW),
    indices:buffer(gl.ELEMENT_ARRAY_BUFFER,l.indices,gl.STATIC_DRAW)
  }));
  return sleepy=>{
    gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);
    layers.forEach((l,i)=>{
      if (l.name==='sleepFace' && !sleepy) return;
      gl.bindBuffer(gl.ARRAY_BUFFER,parts[i].p);gl.bufferSubData(gl.ARRAY_BUFFER,0,l.positions);
      gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,parts[i].uv);gl.vertexAttribPointer(uv,2,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,parts[i].indices);
      gl.drawElements(gl.TRIANGLES,l.indices.length,gl.UNSIGNED_SHORT,0);
    });
  };
}

// Software rendering for embedded browsers without WebGL. Each rest triangle is
// axis-aligned on two sides, so its affine mapping needs just two divisions.
function softwareSkin(canvas, atlas, layers) {
  const ctx=canvas.getContext('2d');
  return sleepy=>{
    const scale=canvas.width/1254;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
    for (const l of layers) {
      if (l.name==='sleepFace' && !sleepy) continue;
      const [ax,ay,width,height]=l.atlas, [ox,oy]=l.rect, pos=l.positions;
      for(let k=0;k<l.indices.length;k+=3) {
        const odd=k%6!==0;
        const [a,b,c]=odd ? [l.indices[k+1],l.indices[k+2],l.indices[k]] : l.indices.subarray(k,k+3);
        const rest=l.vertices[a], dx=l.vertices[b][0]-rest[0], dy=l.vertices[c][1]-rest[1];
        const x=pos[2*a], y=pos[2*a+1];
        const m=(pos[2*b]-x)/dx,n=(pos[2*b+1]-y)/dx,r=(pos[2*c]-x)/dy,s=(pos[2*c+1]-y)/dy;
        ctx.save();ctx.setTransform(scale,0,0,scale,0,0);
        ctx.beginPath();
        const cx=(x+pos[2*b]+pos[2*c])/3,cy=(y+pos[2*b+1]+pos[2*c+1])/3;
        for(const [j,id] of [a,b,c].entries()){
          const px=pos[2*id],py=pos[2*id+1],len=Math.hypot(px-cx,py-cy)||1;
          const ex=px+.55*(px-cx)/len/scale,ey=py+.55*(py-cy)/len/scale;
          if(j===0)ctx.moveTo(ex,ey);else ctx.lineTo(ex,ey);
        }
        ctx.closePath();ctx.clip();
        ctx.transform(m,n,r,s,x-m*rest[0]-r*rest[1],y-n*rest[0]-s*rest[1]);
        const left=Math.min(rest[0],rest[0]+dx),top=Math.min(rest[1],rest[1]+dy);
        const sx=Math.max(ox,left-3),sy=Math.max(oy,top-3);
        const sw=Math.min(ox+width,left+Math.abs(dx)+3)-sx,sh=Math.min(oy+height,top+Math.abs(dy)+3)-sy;
        ctx.drawImage(atlas,ax+sx-ox,ay+sy-oy,sw,sh,sx,sy,sw,sh);ctx.restore();
      }
    }
  };
}

export async function mountBodyRig(stage) {
  const root=stage.querySelector('.dragon-rig');
  const embedded=document.getElementById('body-rig-data').textContent.trim();
  const data=embedded ? JSON.parse(embedded) : await (await fetch('../assets/body-rig.json')).json();
  const atlas=document.getElementById('body-atlas');
  await atlas.decode();
  const layers=data.layers.map(l=>buildSkin(l,atlas));
  const canvas=document.createElement('canvas');
  canvas.className='body-skin';canvas.setAttribute('aria-hidden','true');
  root.prepend(canvas);
  const draw=gpuSkin(canvas,atlas,layers) || softwareSkin(canvas,atlas,layers);
  const poses=data.bones.map(()=>[1,0,0,1,0,0]);
  const head=root.querySelector('.head-attachments');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let last=0,clock=0,raf,prevKey='',blendStart=0,from;
  function render(now) {
    raf=requestAnimationFrame(render);
    const dt=Math.min(now-last,100);
    const pat=root.closest('.is-patted');
    const activity=pat?'pat':stage.dataset.activity;
    const form=stage.dataset.form || 'awake';
    const key=data.clips[form+'-'+activity]?form+'-'+activity:form+'-idle';
    if(document.hidden || (key===prevKey && now-last<(reduce.matches?180:key.endsWith('-idle') && form!=='awakened'?50:32)))return;
    last=now;
    const clip=data.clips[key] || data.clips['awake-idle'];
    if(key!==prevKey){
      from=poses.map(m=>m.slice());blendStart=now;
      if(!prevKey)blendStart-=240;
      prevKey=key;clock=0;
    }
    if(!reduce.matches)clock=(clock+dt/1000/clip.period)%1;
    const frame=clock*clip.frames.length, idx=Math.floor(frame);
    const a=clip.frames[idx], b=clip.frames[(idx+1)%clip.frames.length], f=frame-idx;
    const t=reduce.matches?1:Math.min(1,(now-blendStart)/220), smooth=t*t*(3-2*t);
    for(let i=0;i<poses.length;i++)for(let j=0;j<6;j++){
      const dest=a[i][j]+(b[i][j]-a[i][j])*f;
      poses[i][j]=from[i][j]+(dest-from[i][j])*smooth;
    }
    const size=root.clientWidth;
    if(!size)return;
    const px=Math.max(1,Math.min(1600,Math.round(size*devicePixelRatio)));
    if(canvas.width!==px){canvas.width=px;canvas.height=px;}
    for(const l of layers)deform(l,poses);
    draw(stage.dataset.face==='idle');
    const m=poses[2];
    head.style.transform='matrix('+[...m.slice(0,4),m[4]*size/1254,m[5]*size/1254].join(',')+')';
    root.classList.add('articulated');
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(raf);root.classList.remove('articulated');head.style.transform='';});
  canvas.addEventListener('webglcontextrestored',()=>{canvas.remove();mountBodyRig(stage).catch(console.error);},{once:true});
  window.addEventListener('pagehide',()=>cancelAnimationFrame(raf),{once:true});
  raf=requestAnimationFrame(render);
}
