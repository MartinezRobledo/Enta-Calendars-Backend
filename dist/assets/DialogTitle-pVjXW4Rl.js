import{E as I,F as z,aB as _,G as m,L as p,D as c,aC as N,r as k,H as T,C as j,j as u,J as U,K as w}from"./index-dzuiUihi.js";import{c as F,g as K}from"./DialogContent-Bha9z7pF.js";import{T as B}from"./createSvgIcon-Cz_tAdz0.js";function G(r){return I("MuiCircularProgress",r)}z("MuiCircularProgress",["root","determinate","indeterminate","colorPrimary","colorSecondary","svg","circle","circleDeterminate","circleIndeterminate","circleDisableShrink"]);const L=["className","color","disableShrink","size","style","thickness","value","variant"];let g=r=>r,$,b,R,M;const o=44,W=_($||($=g`
  0% {
    transform: rotate(0deg);
  }

  100% {
    transform: rotate(360deg);
  }
`)),H=_(b||(b=g`
  0% {
    stroke-dasharray: 1px, 200px;
    stroke-dashoffset: 0;
  }

  50% {
    stroke-dasharray: 100px, 200px;
    stroke-dashoffset: -15px;
  }

  100% {
    stroke-dasharray: 100px, 200px;
    stroke-dashoffset: -125px;
  }
`)),J=r=>{const{classes:s,variant:e,color:t,disableShrink:l}=r,a={root:["root",e,`color${p(t)}`],svg:["svg"],circle:["circle",`circle${p(e)}`,l&&"circleDisableShrink"]};return w(a,G,s)},V=m("span",{name:"MuiCircularProgress",slot:"Root",overridesResolver:(r,s)=>{const{ownerState:e}=r;return[s.root,s[e.variant],s[`color${p(e.color)}`]]}})(({ownerState:r,theme:s})=>c({display:"inline-block"},r.variant==="determinate"&&{transition:s.transitions.create("transform")},r.color!=="inherit"&&{color:(s.vars||s).palette[r.color].main}),({ownerState:r})=>r.variant==="indeterminate"&&N(R||(R=g`
      animation: ${0} 1.4s linear infinite;
    `),W)),Z=m("svg",{name:"MuiCircularProgress",slot:"Svg",overridesResolver:(r,s)=>s.svg})({display:"block"}),q=m("circle",{name:"MuiCircularProgress",slot:"Circle",overridesResolver:(r,s)=>{const{ownerState:e}=r;return[s.circle,s[`circle${p(e.variant)}`],e.disableShrink&&s.circleDisableShrink]}})(({ownerState:r,theme:s})=>c({stroke:"currentColor"},r.variant==="determinate"&&{transition:s.transitions.create("stroke-dashoffset")},r.variant==="indeterminate"&&{strokeDasharray:"80px, 200px",strokeDashoffset:0}),({ownerState:r})=>r.variant==="indeterminate"&&!r.disableShrink&&N(M||(M=g`
      animation: ${0} 1.4s ease-in-out infinite;
    `),H)),sr=k.forwardRef(function(s,e){const t=T({props:s,name:"MuiCircularProgress"}),{className:l,color:a="primary",disableShrink:f=!1,size:i=40,style:h,thickness:n=3.6,value:x=0,variant:y="indeterminate"}=t,E=j(t,L),d=c({},t,{color:a,disableShrink:f,size:i,thickness:n,value:x,variant:y}),v=J(d),C={},D={},P={};if(y==="determinate"){const S=2*Math.PI*((o-n)/2);C.strokeDasharray=S.toFixed(3),P["aria-valuenow"]=Math.round(x),C.strokeDashoffset=`${((100-x)/100*S).toFixed(3)}px`,D.transform="rotate(-90deg)"}return u.jsx(V,c({className:U(v.root,l),style:c({width:i,height:i},D,h),ownerState:d,ref:e,role:"progressbar"},P,E,{children:u.jsx(Z,{className:v.svg,ownerState:d,viewBox:`${o/2} ${o/2} ${o} ${o}`,children:u.jsx(q,{className:v.circle,style:C,ownerState:d,cx:o,cy:o,r:(o-n)/2,fill:"none",strokeWidth:n})})}))}),A=["className","id"],O=r=>{const{classes:s}=r;return w({root:["root"]},K,s)},Q=m(B,{name:"MuiDialogTitle",slot:"Root",overridesResolver:(r,s)=>s.root})({padding:"16px 24px",flex:"0 0 auto"}),er=k.forwardRef(function(s,e){const t=T({props:s,name:"MuiDialogTitle"}),{className:l,id:a}=t,f=j(t,A),i=t,h=O(i),{titleId:n=a}=k.useContext(F);return u.jsx(Q,c({component:"h2",className:U(h.root,l),ownerState:i,ref:e,variant:"h6",id:a??n},f))});export{sr as C,er as D};
