(() => {
  'use strict';
  const quiz = document.querySelector('[data-public-practice]');
  if (quiz) {
    quiz.querySelectorAll('fieldset').forEach(field => {
      field.querySelector('button').addEventListener('click', () => {
        const selected = field.querySelector('input:checked');
        const result = field.querySelector('[role="status"]');
        if (!selected) { result.textContent = '답을 하나 골라주세요.'; return; }
        const correct = field.dataset.answer;
        result.textContent = selected.value === correct ? '정답입니다. 아래에서 근거를 확인하세요.' : '다시 확인해 보세요. 아래에서 선택지별 근거를 볼 수 있어요.';
        field.querySelector('details').open = true;
      });
    });
  }
  const form = document.querySelector('[data-review-note]');
  if (!form) return;
  const output = document.querySelector('#review-output');
  const save = document.querySelector('#review-download');
  let note = '';
  const actions = {
    concept: '개념의 뜻과 적용 조건을 자신의 말로 설명한 뒤, 필요한 식이나 근거를 다시 만드세요.',
    condition: '놓친 범위·단위·예외를 원문에서 표시하고, 그 조건이 풀이에 들어가는 위치를 적으세요.',
    calculation: '처음 잘못된 줄부터 다시 계산하고, 부호·단위·최종 답안 선택을 확인하세요.',
    evidence: '고른 선지와 충돌하는 원문 문장을 찾고, 선지에서 바꿔야 할 표현을 적으세요.'
  };
  const invalidate = () => { note = ''; save.hidden = true; output.textContent = '입력한 내용으로 정리하기를 누르세요.'; };
  form.addEventListener('input', invalidate);
  form.addEventListener('reset', () => { note=''; save.hidden=true; output.textContent=''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    for (const name of ['reference','stuck','next']) {
      if (!String(data.get(name)).trim()) {
        output.textContent = '공백 대신 내용을 입력해 주세요.';
        form.elements.namedItem(name).focus();
        return;
      }
    }
    note = [
      '# 기출 복습 메모',
      '문항: ' + String(data.get('reference')).trim(),
      '막힌 부분: ' + String(data.get('stuck')).trim(),
      '다음 행동: ' + actions[data.get('reason')],
      '내가 확인할 조건: ' + String(data.get('next')).trim(),
      '재풀이 확인: 해설 없이 풀이 근거를 설명하고, 놓친 조건을 다시 확인했는가?'
    ].join('\n\n');
    output.textContent=note; save.hidden=false;
  });
  save.addEventListener('click', () => {
    if (!note) return;
    const url=URL.createObjectURL(new Blob([note],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a'); a.href=url; a.download='기출-복습-메모.txt'; a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });
})();
