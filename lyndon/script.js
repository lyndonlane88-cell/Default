{
  const $ = id => document.getElementById(id);
  $('year').textContent = new Date().getFullYear();

  // Probe demo: the trace is drawn for every position the probe has passed.
  const FLAWS = [31, 76]; // percent along the part, matching the shapes in #flaws
  const pos = $('pos');
  const shapes = $('flaws').children;
  const x = p => 20 + p * 5.6;
  const signal = p => 120 - 6 * Math.abs(Math.sin(p * 1.7)) -
    FLAWS.reduce((sum, f) => sum + 84 * Math.exp(-((p - f) ** 2) / 9), 0);
  let min = 0;
  let max = 0;

  const scan = () => {
    const p = +pos.value;
    min = Math.min(min, p);
    max = Math.max(max, p);
    let points = '';
    for (let i = min; i <= max; i += 0.5) points += `${x(i)},${signal(i)} `;
    $('trace').setAttribute('points', points);
    $('probe').setAttribute('transform', `translate(${x(p)})`);
    const found = FLAWS.filter((f, i) => {
      const hit = max >= f;
      shapes[i].classList.toggle('found', hit);
      return hit;
    }).length;
    $('read').textContent = `${found} of ${FLAWS.length} flaws found`;
  };
  pos.addEventListener('input', scan);
  scan();

  $('copy').addEventListener('click', async e => {
    const button = e.currentTarget;
    try {
      await navigator.clipboard.writeText('lyndonlane@fastlanecourierservices.com');
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Select the address above';
    }
    setTimeout(() => { button.textContent = 'Copy email'; }, 2000);
  });
}
