// Each shot lasts five seconds. Null frames the whole team.
export const shots = [0, null, 1, 2, 3, null];
export const duration = shots.length * 5;
export const scripts = {
  'zh-CN': [
    ['观看短片', '退出短片', '播放进度', '重播'],
    ['消失的四秒', '明明有十秒可以撤销，为什么第六秒按钮就消失了？'],
    ['两条线索', '一位伙伴查计时器，另一位重现连续删除。'],
    ['谁关掉了按钮？', '第二次删除时，第一条笔记的计时器还在控制同一个按钮。'],
    ['再删一次试试', '第 0 秒删周报，第 6 秒删预算。第 9 秒撤销周报，预算还剩几秒？'],
    ['还剩七秒', '让每条笔记单独计时。再跑一遍，确认两条记录都能分别撤销。'],
    ['轮到你验收', '打开代码差异，核对计时器的改动和两条测试结果。'],
  ],
  en: [
    ['Watch film', 'Exit film', 'Playback position', 'Replay'],
    ['Four missing seconds', 'Undo should last ten seconds. Why does it vanish after six?'],
    ['Two leads', 'One partner traces the timer. Another repeats the deletions.'],
    ['Who hid Undo?', 'After the second deletion, the first timer still controls the same button.'],
    ['Try it twice', 'Delete at 0s and 6s. Undo the first at 9s. How long is left for the second?'],
    ['Seven seconds', 'Give each note its own timer. Run the test again and undo each separately.'],
    ['Your review', 'Check the timer changes in the diff and verify both test results.'],
  ],
  ja: [
    ['短編を見る', '終了', '再生位置', 'もう一度'],
    ['消えた4秒', '10秒間取り消せるはずが、なぜ6秒でボタンが消える？'],
    ['二つの手がかり', '一人はタイマーを調べ、もう一人は連続削除を再現します。'],
    ['ボタンを消したのは？', '二度目の削除後も、最初のタイマーが同じボタンを制御しています。'],
    ['もう一度削除', '0秒と6秒に削除。9秒で最初の削除を取り消すと、次は残り何秒？'],
    ['残り7秒', 'メモごとにタイマーを分け、それぞれ取り消せるか再テストします。'],
    ['最後はあなたの確認', '差分でタイマーの変更と二つのテスト結果を確認します。'],
  ],
  ko: [
    ['단편 보기', '종료', '재생 위치', '다시 보기'],
    ['사라진 4초', '10초 동안 취소할 수 있는데 왜 6초 만에 버튼이 사라질까요?'],
    ['두 가지 단서', '한 명은 타이머를 추적하고 다른 한 명은 연속 삭제를 재현합니다.'],
    ['버튼이 사라진 이유', '두 번째 삭제 후에도 첫 타이머가 같은 버튼을 제어합니다.'],
    ['한 번 더 삭제', '0초와 6초에 삭제하고 9초에 첫 삭제를 취소하면 두 번째는 몇 초 남을까요?'],
    ['남은 시간은 7초', '메모별로 타이머를 분리하고 각각 취소되는지 다시 테스트합니다.'],
    ['마지막 검토', '코드 변경 내역에서 타이머 수정과 두 테스트 결과를 확인하세요.'],
  ],
  es: [
    ['Ver corto', 'Salir', 'Posición', 'Repetir'],
    ['Faltan cuatro segundos', 'Hay diez segundos para deshacer. ¿Por qué desaparece el botón a los seis?'],
    ['Dos pistas', 'Un agente rastrea el temporizador. Otro reproduce los dos borrados.'],
    ['¿Quién lo ocultó?', 'Tras el segundo borrado, el primer temporizador aún controla el mismo botón.'],
    ['Borra dos veces', 'Borra en los segundos 0 y 6. Deshaz el primer borrado en el 9. ¿Cuánto queda?'],
    ['Siete segundos', 'Asigna un temporizador a cada nota y comprueba que ambas se puedan recuperar.'],
    ['Tu revisión', 'Revisa los cambios del temporizador y los resultados de las dos pruebas.'],
  ],
};
