/* Footer dots (2026-11-30, beta tester request). Version 2026-11-30.1.
   A " · " separator in an app footer (.appver) never starts a line: the space before each dot becomes a no-break space,
   so when the footer wraps, the dot stays at the end of the line above and the next line starts with the next item.
   Display only; runs after shared/brand.js builds the footer and again whenever an app rewrites its footer. */
(function(){var RE=/[ \t]+·(?=[ \t])/g;
 function fix(el){ var w=document.createTreeWalker(el,4,null), n, list=[]; while((n=w.nextNode())) if(/[ \t]·[ \t]/.test(n.nodeValue)) list.push(n);
  for(var i=0;i<list.length;i++) list[i].nodeValue=list[i].nodeValue.replace(RE,' ·') }
 function run(){ var els=document.querySelectorAll('.appver'); for(var i=0;i<els.length;i++){ (function(el){ fix(el); try{ new MutationObserver(function(){ fix(el) }).observe(el,{childList:true,characterData:true,subtree:true}) }catch(e){} })(els[i]) } }
 if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run); else run();
})();
