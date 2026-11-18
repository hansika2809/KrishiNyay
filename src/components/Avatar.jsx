// Farmer photo. Uploaded photos are stored in farmer.photo as a data-URL;
// seeded (synthetic) farmers get a deterministic illustrated portrait.
const SKIN = ['#c68642', '#a86b3c', '#8d5524', '#d9a066', '#b07a4a', '#9a6233'];
const BG = ['#dcfce7', '#fef3c7', '#e0f2fe', '#fce7f3', '#ede9fe', '#ffedd5'];
const CLOTH = ['#f8fafc', '#e2e8f0', '#fde68a', '#bfdbfe', '#fecaca', '#bbf7d0'];
const TURBAN = ['#ea580c', '#dc2626', '#f59e0b', '#ffffff', '#16a34a', '#0ea5e9'];
const DUPATTA = ['#db2777', '#f97316', '#e11d48', '#7c3aed', '#facc15', '#16a34a'];

function h(n, k) {
  let x = (n * 2654435761 + k * 40503) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

export default function Avatar({ id, gender, photo, size = 44, ring = false }) {
  const style = { width: size, height: size, borderRadius: '50%', flex: 'none', boxShadow: ring ? '0 0 0 3px #fff, 0 0 0 5px var(--brand)' : undefined };
  if (photo) return <img src={photo} alt="Farmer" style={{ ...style, objectFit: 'cover' }} />;
  const skin = SKIN[h(id, 1) % SKIN.length];
  const bg = BG[h(id, 2) % BG.length];
  const cloth = CLOTH[h(id, 3) % CLOTH.length];
  const female = gender === 'Female';
  const turban = !female && h(id, 4) % 2 === 0;
  const moustache = !female && h(id, 5) % 3 !== 0;
  const grey = h(id, 6) % 4 === 0;
  const hair = grey ? '#9ca3af' : '#1f2937';
  return (
    <svg viewBox="0 0 64 64" style={style} role="img" aria-label="Farmer portrait">
      <circle cx="32" cy="32" r="32" fill={bg} />
      {female && <path d="M14 64 C14 30 18 12 32 12 C46 12 50 30 50 64 Z" fill={DUPATTA[h(id, 7) % DUPATTA.length]} />}
      <path d="M10 64 C12 50 20 45 32 45 C44 45 52 50 54 64 Z" fill={female ? DUPATTA[h(id, 8) % DUPATTA.length] : cloth} />
      <rect x="27.5" y="38" width="9" height="9" rx="3" fill={skin} />
      <ellipse cx="32" cy="29" rx="11" ry="13" fill={skin} />
      {!female && !turban && <path d="M21 26 C21 16 43 16 43 26 C41 21 23 21 21 26 Z" fill={hair} />}
      {female && <path d="M21.5 27 C22 17 42 17 42.5 27 C40 21 34 20 32 22 C30 20 24 21 21.5 27 Z" fill="#1f2937" />}
      {female && <path d="M17 64 C16 38 19 18 32 15 C45 18 48 38 47 64 L44 64 C44 40 42 22 32 19 C22 22 20 40 20 64 Z" fill={DUPATTA[h(id, 7) % DUPATTA.length]} opacity=".95" />}
      {turban && (
        <g>
          <path d="M19.5 24 C18 12 46 12 44.5 24 C40 20 24 20 19.5 24 Z" fill={TURBAN[h(id, 9) % TURBAN.length]} />
          <path d="M21 21 C27 16 37 16 43 21" stroke="rgba(0,0,0,.18)" strokeWidth="1.4" fill="none" />
          <path d="M22 17.5 C28 13.5 36 13.5 42 17.5" stroke="rgba(0,0,0,.15)" strokeWidth="1.2" fill="none" />
        </g>
      )}
      <circle cx="27.5" cy="29" r="1.4" fill="#1f2937" />
      <circle cx="36.5" cy="29" r="1.4" fill="#1f2937" />
      {female && <circle cx="32" cy="24.2" r="1.1" fill="#dc2626" />}
      {moustache ? (
        <path d="M26.5 35.2 C29 33.4 31 34.2 32 35 C33 34.2 35 33.4 37.5 35.2 C35 35.6 33.5 36 32 35.8 C30.5 36 29 35.6 26.5 35.2 Z" fill={hair} />
      ) : (
        <path d="M28.5 35.5 C30.5 37.2 33.5 37.2 35.5 35.5" stroke="#6b3a1e" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}
