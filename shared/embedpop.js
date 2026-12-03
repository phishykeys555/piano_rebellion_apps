/* embedpop.js v1.0.0 (2026-12-03; owner report from a Notion song page: "This is failing to play when I scroll up the page").
   Why: Notion removes an embed's iframe from the page once it scrolls out of view and loads it fresh (at 0:00) when it scrolls back,
   so any sound playing inside the embed stops. Seen on the live song page in Chromium: 1 song-player frame, scroll up, 0 frames.
   Nothing inside the iframe can stop that, so inside an embed the app offers its own tab, which keeps playing while the student scrolls.
   Plain script, no build step: <script src="../shared/embedpop.js"></script> gives window.EmbedPop.
     EmbedPop.inFrame                 true inside an iframe (Notion, Google Sites, ...)
     EmbedPop.add(after, url, onOpen) inside a frame only: puts a one-line tip with a "Play in its own tab" link right after the element
                                      `after`. url() returns the link (the app's current settings) at the moment of the tap; onOpen()
                                      runs on the tap (apps stop their own sound there, so the two never play at once). No-op outside a frame. */
(function(){
  var inFrame=(function(){try{return window.self!==window.top}catch(e){return true}})();
  function add(after,url,onOpen){
    if(!inFrame||!after||!after.parentNode||document.querySelector('.chma-pop'))return null;
    if(!document.getElementById('chma-pop-css')){var st=document.createElement('style');st.id='chma-pop-css';
      st.textContent='.chma-pop{margin:8px 0 4px;font-size:14px;line-height:1.4;opacity:.92}.chma-pop a{display:inline-block;margin-left:6px;padding:6px 12px;min-height:32px;border-radius:999px;font-weight:700;text-decoration:none;background:#1f6feb;color:#fff;white-space:nowrap}.chma-pop a:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
      document.head.appendChild(st)}
    var p=document.createElement('p');p.className='chma-pop';
    p.appendChild(document.createTextNode('Scrolling away stops the player inside this page.'));
    var a=document.createElement('a');a.target='_blank';a.rel='noopener';a.textContent='Play in its own tab ↗';a.href=location.href;
    function fresh(){try{a.href=url()}catch(e){a.href=location.href}}
    a.addEventListener('pointerdown',fresh);a.addEventListener('focus',fresh);
    a.addEventListener('click',function(){fresh();try{if(onOpen)onOpen()}catch(e){}});
    p.appendChild(a);after.parentNode.insertBefore(p,after.nextSibling);return p}
  window.EmbedPop={inFrame:inFrame,add:add};
})();
