// Original landscape. A fixed seed keeps the skyline identical during hydration.
import { memo } from 'react';
function Landscape() {
  let seed=23;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const ridge=(points,color,jitter=2)=>{
    let d='M0 245';
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1], [xx,yy]=points[i];
      for(let j=x;j<xx;j+=3) d+=' L'+j+' '+Math.round(y+(yy-y)*(j-x)/(xx-x)+rand()*jitter);
    }
    return <path fill={color} d={d+'V245Z'}/>;
  };
  const trees=(x,y,n,scale,color)=>Array.from({length:n},(_,i)=>
    <use key={i} href="#cypress" fill={color} transform={'translate('+(x+i*scale*12)+' '+(y+rand()*5)+') scale('+scale+' '+(scale*(.48+rand()*.66))+')'}/>);
  return <svg className="landscape" viewBox="0 0 760 244" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stopColor="#f1e4c9"/><stop offset=".68" stopColor="#ffecc6"/><stop offset="1" stopColor="#f6ddb3"/></linearGradient>
      <linearGradient id="water" x2="0" y2="1"><stop stopColor="#f7e5bf"/><stop offset="1" stopColor="#8cae9c"/></linearGradient>
      <path id="cypress" d="M0 0L-1-8C-12-10-4-55 0-68C4-54 10-12 2-8L1 0Z"/>
      <g id="hall"><path d="M-25 0v-30h50V0" fill="#ead7b1"/><path d="M-22-30C-22-47-5-47 0-56C5-47 22-47 22-30Z" fill="#456962"/><path d="M0-62v9M-26-30h52" stroke="#264e49" strokeWidth="2"/>
        <path d="M-15-30h9V0h-9zm23 0h17V0H8z" fill="#b9ac8b"/>
        {[-19,-10,0,10,19].map(x=><path key={x} transform={'translate('+x+' 0)'} d="M-2-2v-15q2-9 4 0v15z" fill="#446059"/>)}
      </g>
      <g id="tower"><path fill="#d7bf97" d="M-4 0l1-84h6L4 0z"/><path fill="#887f65" d="M0 0v-84h3L4 0z"/><path fill="#385a50" d="M-6-58h12l-3 5h-6zM-5-77h10l-2 4h-6zM-4-84l4-22 4 22z"/></g>
    </defs>
    <path d="M0 0h760v244H0z" fill="url(#sky)"/>
    <circle cx="414" cy="99" r="52" fill="#ecb661"/>
    <g fill="none" stroke="#fff4d8" opacity=".72"><circle cx="414" cy="99" r="59"/><circle cx="414" cy="99" r="64"/></g>
    <path fill="#fff5db" opacity=".8" d="M185 84q52-3 61-9t34 0q42 3 48 7l74 4zm303-40q54-6 69-2t94 4zM347 109l146-3 54 3Z"/>
    {ridge([[0,140],[150,70],[222,119],[291,96],[335,119],[384,137],[463,113],[520,78],[543,85],[579,63],[629,92],[697,51],[760,35]],'#d4c6a5',4)}
    {ridge([[0,140],[128,93],[245,139],[296,124],[370,156],[512,114],[540,126],[639,87],[679,99],[760,59]],'#adbaa3',4)}
    {ridge([[0,114],[155,126],[229,143],[280,148],[366,173],[424,166],[534,139],[593,135],[760,108]],'#80a293',3)}
    {ridge([[0,110],[170,145],[290,165],[367,181],[458,173],[610,148],[760,111]],'#60877a')}
    <path fill="url(#water)" d="M0 180h760v70H0z"/>
    {Array.from({length:85},(_,i)=><path key={i} stroke="#fff4da" opacity={rand()} d={'M'+(rand()*600)+' '+(182+rand()*64)+'h'+(rand()*53)}/>)}
    <g fill="none" stroke="#475c4f" strokeWidth="1.6" strokeLinecap="round">{[[302,62],[334,47],[357,68],[270,80],[464,41]].map(([x,y],i)=><path key={x} transform={'translate('+x+' '+y+') scale('+(i%2?.7:1)+')'} d="M-8-4q6 0 8 4 3-6 10-6"/>)}</g>
    {trees(440,180,13,.51,'#547567')}
    {trees(581,174,16,.94,'#496e60')}
    <use href="#tower" transform="translate(537 176) scale(.93)"/>
    <use href="#tower" transform="translate(634 170) scale(1.19)"/>
    <use href="#hall" transform="translate(584 175) scale(1.44)"/>
    <use href="#hall" transform="translate(539 178) scale(.76)"/>
    <use href="#hall" transform="translate(626 175) scale(.82)"/>
    <use href="#hall" transform="translate(507 180) scale(.55)"/>
    {trees(454,183,5,.55,'#32594e')}{trees(628,178,7,1.3,'#30574c')}
    {ridge([[0,244],[420,186],[479,178],[560,171],[620,162],[702,152],[760,130]],'#3e6557',4)}
    <path fill="#efdbb4" d="M240 191q138-14 208-4t105 9l-130 21-168 11z"/>
    <path fill="url(#water)" d="M140 183q328 3 393 8l-196 34-210 18z"/>
    {trees(697,198,5,2.1,'#173f39')}
    {trees(158,240,9,.9,'#285449')}
    {ridge([[0,174],[135,170],[247,216],[321,224],[375,243],[520,214],[616,183],[720,165],[760,146]],'#234e44',5)}
    {trees(600,214,5,.91,'#123d37')}
    {ridge([[0,170],[280,245],[450,247],[562,226],[709,190],[760,171]],'#143d36',4)}
    <g stroke="#fff2cb" opacity=".62">{Array.from({length:30},(_,i)=><path key={i} d={'M'+(306+rand()*145)+' '+(184+rand()*27)+'h'+(6+rand()*32)}/>)}</g>
  </svg>;
}
export default memo(Landscape);
