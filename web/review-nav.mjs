// Native disclosures keep closed tools out of keyboard navigation. A route
// change or an action inside a picker dismisses it without stealing a file
// chooser's focus. Regular evidence disclosures stay open for comparison.
function mountReviewNav(){
  const pickers = [...document.querySelectorAll('.review-picker')];
  const views = [...document.querySelectorAll('#tabs a')];
  if (location.pathname.endsWith('/select.html') && /^https?:$/.test(location.protocol)) {
    const home = document.querySelector('.bar .brand');
    home.href = '/#home';
    home.setAttribute('aria-label', 'QNX Hub · Home');
  }
  function close(picker, restore = false){
    picker.open = false;
    if (restore) picker.querySelector('summary').focus({preventScroll:true});
  }
  function dismissOutside(event){
    for (const picker of pickers) {
      if (picker.open && !picker.contains(event.target)) close(picker);
    }
  }
  document.addEventListener('focusin', dismissOutside);
  document.addEventListener('click', dismissOutside);
  for (const picker of pickers) {
    picker.addEventListener('click', event => {
      if (event.target.closest('button,a')) close(picker, picker.contains(document.activeElement));
    });
    picker.addEventListener('keydown', event => {
      if (event.key === 'Escape' && picker.open) {
        event.preventDefault();
        close(picker, true);
      } else if (['ArrowDown','ArrowUp'].includes(event.key)) {
        event.preventDefault();
        picker.open = true;
        const items = [...picker.querySelectorAll('a,button:enabled')].filter(n => !n.closest('[hidden]'));
        if (!items.length) return;
        const index = items.indexOf(document.activeElement);
        const next = event.key === 'ArrowDown' ? index+1 : index < 0 ? items.length-1 : index-1;
        items[(next+items.length)%items.length].focus();
      }
    });
  }
  return active => {
    for (const picker of pickers) if (picker.open) close(picker, picker.contains(document.activeElement));
    for (const link of views) {
      if (link.hash === active) {
        link.setAttribute('aria-current','page');
        el('viewName').textContent = link.textContent;
      } else link.removeAttribute('aria-current');
    }
  };
}
