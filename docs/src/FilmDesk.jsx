import {
  Check,
  CodeXml,
  GitBranch,
  MessageSquare,
  MousePointer2,
  Search,
  Send,
  Terminal,
} from 'lucide-react';
import './film.css';

const ramp = (t, start, length = 0.1) => Math.max(0, Math.min(1, (t - start) / length));
function reveal(t, start) {
  const k = ramp(t, start);
  return { opacity: k, transform: `translateY(${(1 - k) * 0.8}em)` };
}
function type(text, t, start, length) {
  const n = ramp(t, start, length);
  return text.slice(0, Math.ceil(n * text.length)) + (n < 1 ? '▏' : '');
}
function Graph({ p, commit = false }) {
  const fork = commit ? 1 : ramp(p, 0.4, 0.2);
  const head = commit ? ramp(p, 0.58, 0.22) : 0;
  return (
    <svg className="history" viewBox="0 0 380 78">
      <path d="M18 17 H132" stroke="#93b9ff" />
      <circle cx="18" cy="17" r="6" />
      <circle cx="132" cy="17" r="6" />
      <text x="149" y="22">
        main
      </text>
      <g stroke="#7debd0" fill="none" strokeDasharray="1">
        <path pathLength="1" strokeDashoffset={1 - head} d="M132 17 C132 50 166 60 221 60" />
      </g>
      <g opacity={fork} fill="#85f1d4">
        <circle cx="132" cy="17" r="10" fill="none" stroke="#85f1d4" opacity={1 - head} />
        <circle cx="221" cy="60" r={7 * head} />
        <text x={148 + head * 89} y={43 + head * 22}>
          fix/undo
        </text>
      </g>
    </svg>
  );
}
function Scene({ i, p, s }) {
  const files = ['undo.ts', 'undo.test.ts'];
  switch (i) {
    case 0:
      return (
        <>
          <div className="bubble own">
            {type(s.ask, p, 0, 0.32)} <Send />
          </div>
          <div className="bubble" style={reveal(p, 0.38)}>
            <CodeXml />
            {type(s.dev, p, 0.4, 0.22)}
          </div>
          <div className="bubble violet" style={reveal(p, 0.67)}>
            <Search />
            {type(s.test, p, 0.69, 0.21)}
          </div>
        </>
      );
    case 1:
      return (
        <>
          <div className="shell">
            <Terminal />
            {type('git switch -c fix/undo', p, 0.03, 0.36)}
          </div>
          <Graph p={p} />
          <div className="file-row" style={reveal(p, 0.66)}>
            <GitBranch />
            fix/undo <Check />
          </div>
        </>
      );
    case 2:
      return (
        <>
          <div className="file-row">
            <GitBranch />
            fix/undo　 /　 undo.ts
          </div>
          <code className="del" style={reveal(p, 0.04)}>
            − clearTimeout(timer)
          </code>
          <code className="del" style={reveal(p, 0.13)}>
            − timer = start(id)
          </code>
          <code className="add" style={reveal(p, 0.22)}>
            + clearTimeout(timers[id])
          </code>
          <code className={'add ' + (p > 0.64 ? 'marked' : '')} style={reveal(p, 0.35)}>
            + timers[id] = start(id) <MessageSquare />
          </code>
          <MousePointer2
            className="pointer"
            style={{
              left: 52 + 36 * ramp(p, 0.35, 0.3) + '%',
              top: 27 + 45 * ramp(p, 0.35, 0.3) + '%',
              transform: p > 0.64 && p < 0.71 ? 'scale(.7)' : '',
            }}
          />
        </>
      );
    case 3:
      return (
        <>
          <div className="file-row">
            <MessageSquare />
            undo.ts　 L24
          </div>
          <div className="bubble own">{type(s.note, p, 0.02, 0.32)}</div>
          {p < 0.52 ? (
            <div className="send" style={{ opacity: ramp(p, 0.22), transform: p > 0.45 ? 'scale(.9)' : '' }}>
              <Send />
              {s.send}
            </div>
          ) : (
            <div className="bubble" style={reveal(p, 0.53)}>
              <CodeXml />
              {type(s.reply, p, 0.55, 0.34)}
            </div>
          )}
        </>
      );
    case 4: {
      const sec = Math.min(9, Math.floor(p * 13));
      return (
        <>
          <div className="file-row">
            <Terminal />
            undo.test.ts <b>+{sec}s</b>
          </div>
          {['A', 'B'].map((name, j) => {
            const left = 10 - sec + j * 6;
            return (
              <div className="timer" key={name} style={{ opacity: j && sec < 6 ? 0.28 : 1 }}>
                {name}
                <div>
                  <div style={{ width: (j && sec < 6 ? 0 : left * 10) + '%' }} />
                </div>
                {j && sec < 6 ? '—' : !j && sec === 9 ? '↶ ✓' : left + 's'}
              </div>
            );
          })}
          <div className="pass" style={reveal(p, 0.74)}>
            <Check /> PASS　2 / 2
          </div>
        </>
      );
    }
    case 5: {
      const staged = p > 0.58;
      return (
        <>
          <div className="file-row">
            {s.stages[0]}　{staged ? 0 : 2}　→　
            <b>
              {s.stages[1]}　{staged ? 2 : 0}
            </b>
          </div>
          {files.map((file, j) => (
            <div
              key={file}
              className={'change ' + (staged ? 'staged' : '')}
              style={{ transform: `translateX(${ramp(p, 0.54 + 0.07 * j, 0.17) * 22}%)` }}
            >
              {staged ? <Check /> : j ? 'A' : 'M'}　{file}
            </div>
          ))}
          <div className="shell">
            <Terminal />
            {type('git add undo.ts undo.test.ts', p, 0.04, 0.46)}
          </div>
        </>
      );
    }
    case 6:
      return (
        <>
          <div className="shell">
            <Terminal />
            {type('git commit -m "fix: undo"', p, 0.02, 0.44)}
          </div>
          <Graph p={p} commit />
          <div className="pass" style={reveal(p, 0.78)}>
            <Check />
            a73f91c　{s.stages[2]}
          </div>
        </>
      );
  }
}
export function FilmDesk({ chapter, progress, script }) {
  return (
    <div className="film-desk">
      <div className="desk-header">
        <span>
          0{chapter + 1}　{script.titles[chapter]}
        </span>
        <small>{script.demo}</small>
      </div>
      <div className="desk-body">
        <Scene i={chapter} p={progress} s={script} />
      </div>
    </div>
  );
}
