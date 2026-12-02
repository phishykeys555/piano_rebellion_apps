/* Footer dots. Version 2026-12-01.1 (2026-12-01; 2026-11-30.1 first version). Beta tester request.
   In an app footer (.appver), a " · " separator shows only between two items on the same line:
   when the footer wraps at a dot, that dot becomes an invisible line break, whether it would start the new line or end the old one.
   Display only; runs after shared/brand.js builds the footer, again whenever an app rewrites its footer, and on resize. */
(function(){var RE=/[ \t ]+·[ \t]+/;
 function split(el){ var w=document.createTreeWalker(el,4,null), n, list=[]; while((n=w.nextNode())) if(RE.test(n.nodeValue)&&!(n.parentNode&&n.parentNode.className==='chma-dot')) list.push(n);
  for(var i=0;i<list.length;i++){ var t=list[i], m; while(t&&(m=t.nodeValue.match(RE))){
   var rest=t.splitText(m.index); var after=rest.splitText(m[0].length);
   var d=document.createElement('span'); d.className='chma-dot'; d.textContent=' ·'; var sp=document.createTextNode(' ');
   rest.parentNode.replaceChild(d,rest); d.parentNode.insertBefore(sp,d.nextSibling); t=after } } }
 function top(node,end){ var r=document.createRange(); try{ if(node.nodeType===3){ var L=node.nodeValue.length; if(!L) return null; r.setStart(node,end?L-1:0); r.setEnd(node,end?L:1) } else r.selectNodeContents(node) }catch(e){ return null }
  var b=r.getClientRects(); if(!b.length) return null; return end?b[b.length-1].top:b[0].top }
 function edge(node,fwd){ while(node){ var n=node; while(n&&n.nodeType===1&&n.className!=='chma-dot'&&n.firstChild) n=fwd?n.firstChild:n.lastChild;
   if(n&&n.nodeType===3&&n.nodeValue.trim()) return n; if(n&&n.nodeType===1&&n.className!=='chma-dot'&&n.textContent.trim()) return n;
   node=fwd?node.nextSibling:node.previousSibling } return null }
 function lay(el){ var ds=el.querySelectorAll('.chma-dot'), i; for(i=0;i<ds.length;i++) ds[i].style.cssText='';
  var hide=[]; for(i=0;i<ds.length;i++){ var d=ds[i], a=edge(d.previousSibling,false), b=edge(d.nextSibling,true); if(!a||!b) continue;
   var ta=top(a,true), tb=top(b,false); if(ta!==null&&tb!==null&&Math.abs(ta-tb)>2) hide.push(d) }
  for(i=0;i<hide.length;i++) hide[i].style.cssText='display:block;height:0;overflow:hidden' }
 var busy=false; function fix(el){ if(busy) return; busy=true; try{ split(el); lay(el) }finally{ busy=false } }
 function all(){ var els=document.querySelectorAll('.appver'); for(var i=0;i<els.length;i++) fix(els[i]) }
 function run(){ var els=document.querySelectorAll('.appver'); for(var i=0;i<els.length;i++){ (function(el){ fix(el); try{ new MutationObserver(function(){ if(!busy) fix(el) }).observe(el,{childList:true,characterData:true,subtree:true}) }catch(e){} })(els[i]) }
  var t; addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(all,80) }); if(document.fonts&&document.fonts.ready) document.fonts.ready.then(all) }
 if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run); else run();
})();
