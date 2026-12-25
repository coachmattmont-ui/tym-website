(function(){
  var t=document.getElementById('nav-toggle'), n=document.getElementById('nav'), m=document.getElementById('nav-menu');
  if(!t||!n||!m) return;
  function setOpen(open){
    n.classList.toggle('open',open);
    t.classList.toggle('open',open);
    t.setAttribute('aria-expanded',open?'true':'false');
  }
  t.addEventListener('click',function(){ setOpen(!n.classList.contains('open')); });
  m.addEventListener('click',function(e){ if(e.target.tagName==='A') setOpen(false); });
  document.addEventListener('keydown',function(e){ if(e.key==='Escape') setOpen(false); });
})();
