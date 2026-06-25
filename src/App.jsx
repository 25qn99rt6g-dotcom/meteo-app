import { useState, useEffect, useRef, useCallback } from "react";

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const OWM = "https://api.openweathermap.org/data/2.5";
const WIND_DIRS = ["N","NE","E","SE","S","SO","O","NO"];
const getWindDir = (deg) => WIND_DIRS[Math.round(deg / 45) % 8];

const AQI_CFG = [
  { color:"#4ade80", bg:"rgba(74,222,128,0.15)",  label:"Excellent" },
  { color:"#86efac", bg:"rgba(134,239,172,0.15)", label:"Bon"       },
  { color:"#fbbf24", bg:"rgba(251,191,36,0.15)",  label:"Modéré"    },
  { color:"#f97316", bg:"rgba(249,115,22,0.15)",  label:"Mauvais"   },
  { color:"#ef4444", bg:"rgba(239,68,68,0.15)",   label:"Dangereux" },
];
const getAQICfg = (i) => AQI_CFG[Math.min(i - 1, 4)];

// ─── THEME ────────────────────────────────────────────────────────────────────
const getTheme = (id) => {
  if (!id) return { g1:"#062040", g2:"#0d3d70", g3:"#1565a8", accent:"#fbbf24", particle:"clear", orb1:"rgba(251,191,36,0.18)", orb2:"rgba(59,130,246,0.12)" };
  if (id >= 200 && id < 300) return { g1:"#0a0818", g2:"#1a1035", g3:"#2a1858", accent:"#a78bfa", particle:"thunder", orb1:"rgba(139,92,246,0.2)",  orb2:"rgba(167,139,250,0.1)" };
  if (id >= 300 && id < 600) return { g1:"#091520", g2:"#0d2540", g3:"#0f3460", accent:"#60a5fa", particle:"rain",    orb1:"rgba(59,130,246,0.18)", orb2:"rgba(96,165,250,0.1)"  };
  if (id >= 600 && id < 700) return { g1:"#0d1225", g2:"#1a2245", g3:"#2a3568", accent:"#bfdbfe", particle:"snow",    orb1:"rgba(147,197,253,0.15)",orb2:"rgba(199,210,254,0.1)" };
  if (id >= 700 && id < 800) return { g1:"#1a1c28", g2:"#252838", g3:"#303450", accent:"#94a3b8", particle:"fog",     orb1:"rgba(100,116,139,0.2)", orb2:"rgba(148,163,184,0.1)" };
  if (id === 800)             return { g1:"#062040", g2:"#0d3d70", g3:"#1565a8", accent:"#fbbf24", particle:"clear",   orb1:"rgba(251,191,36,0.18)", orb2:"rgba(59,130,246,0.12)" };
  return                             { g1:"#0e2240", g2:"#163670", g3:"#1e4d9e", accent:"#93c5fd", particle:"clouds",  orb1:"rgba(59,130,246,0.15)", orb2:"rgba(147,197,253,0.1)" };
};

// ─── OWM ICON → condition string ─────────────────────────────────────────────
const owmIconToCondition = (icon) => {
  if (!icon) return "clouds";
  const code = icon.slice(0, 2);
  const night = icon.endsWith("n");
  if (code === "01") return night ? "night" : "clear";
  if (code === "02" || code === "03" || code === "04") return "clouds";
  if (code === "09" || code === "10") return "rain";
  if (code === "11") return "thunder";
  if (code === "13") return "snow";
  if (code === "50") return "fog";
  return "clouds";
};

// ─── DATA FETCHING ────────────────────────────────────────────────────────────
async function fetchCityData(name, apiKey) {
  const [wRes, fRes] = await Promise.all([
    fetch(`${OWM}/weather?q=${encodeURIComponent(name)}&appid=${apiKey}&units=metric&lang=fr`),
    fetch(`${OWM}/forecast?q=${encodeURIComponent(name)}&appid=${apiKey}&units=metric&lang=fr`),
  ]);
  if (!wRes.ok) {
    if (wRes.status === 401) throw new Error("Clé API invalide");
    if (wRes.status === 404) throw new Error(`Ville "${name}" introuvable`);
    throw new Error("Erreur réseau");
  }
  const [w, f] = await Promise.all([wRes.json(), fRes.json()]);

  // AQI
  let aqi = null;
  try {
    const aRes = await fetch(`${OWM}/air_pollution?lat=${w.coord.lat}&lon=${w.coord.lon}&appid=${apiKey}`);
    if (aRes.ok) {
      const aData = await aRes.json();
      const c = aData.list[0].components;
      aqi = { index: aData.list[0].main.aqi, pm25: Math.round(c.pm2_5), pm10: Math.round(c.pm10), no2: Math.round(c.no2), o3: Math.round(c.o3) };
    }
  } catch (_) {}

  // Hourly — next 10 slots × 3h
  const hourly = f.list.slice(0, 10).map((s) => {
    const d = new Date(s.dt * 1000);
    return {
      time: d.getHours() + "h",
      icon: s.weather[0].icon,
      condition: owmIconToCondition(s.weather[0].icon),
      temp: Math.round(s.main.temp),
      pop: Math.round((s.pop || 0) * 100),
    };
  });
  hourly[0].time = "Maint.";

  // Daily — one entry per calendar day (prefer midday)
  const byDay = {};
  for (const s of f.list) {
    const day = new Date(s.dt * 1000).toLocaleDateString("fr-FR", { weekday: "short" });
    const hour = new Date(s.dt * 1000).getHours();
    if (!byDay[day] || Math.abs(hour - 12) < Math.abs(new Date(byDay[day].dt * 1000).getHours() - 12)) {
      byDay[day] = s;
    }
  }
  const daily = Object.entries(byDay).slice(0, 5).map(([day, s], i) => ({
    day: i === 0 ? "Auj." : day,
    icon: s.weather[0].icon,
    condition: owmIconToCondition(s.weather[0].icon),
    min: Math.round(s.main.temp_min),
    max: Math.round(s.main.temp_max),
    pop: Math.round((s.pop || 0) * 100),
  }));

  return {
    name: w.name,
    country: w.sys.country,
    lat: w.coord.lat,
    lon: w.coord.lon,
    temp: Math.round(w.main.temp),
    feels: Math.round(w.main.feels_like),
    min: Math.round(w.main.temp_min),
    max: Math.round(w.main.temp_max),
    humidity: w.main.humidity,
    pressure: w.main.pressure,
    visibility: w.visibility,
    wind: { speed: w.wind.speed, deg: w.wind.deg || 0 },
    uv: null, // OWM free tier doesn't include UV in /weather
    sunrise: w.sys.sunrise, // Unix timestamp
    sunset: w.sys.sunset,
    timezone: w.timezone, // offset in seconds from UTC
    condition: { id: w.weather[0].id, desc: w.weather[0].description, icon: w.weather[0].icon },
    aqi,
    hourly,
    daily,
    updatedAt: Date.now(),
  };
}

async function fetchByCoords(lat, lon, apiKey) {
  const [wRes, fRes] = await Promise.all([
    fetch(`${OWM}/weather?lat=${lat}&lon=${lon}&appid=${apiKey}&units=metric&lang=fr`),
    fetch(`${OWM}/forecast?lat=${lat}&lon=${lon}&appid=${apiKey}&units=metric&lang=fr`),
  ]);
  if (!wRes.ok) throw new Error("Erreur géolocalisation");
  const w = await wRes.json();
  return fetchCityData(w.name, apiKey);
}

// ─── GLOBAL CSS ───────────────────────────────────────────────────────────────
const GlobalCSS = () => (
  <style>{`
    *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }
    body { overflow:hidden; }
    ::-webkit-scrollbar { display:none; }
    * { -webkit-tap-highlight-color:transparent; scrollbar-width:none; }
    .leaflet-container { background:#0d2540 !important; }
    .leaflet-tile-pane { filter: brightness(0.7) saturate(0.6); }
    .leaflet-control-attribution { display:none !important; }
    .leaflet-control-zoom { display:none !important; }

    @keyframes rainFall {
      0%   { transform:translateY(-8vh); opacity:0 }
      8%   { opacity:1 }
      92%  { opacity:0.9 }
      100% { transform:translateY(108vh); opacity:0 }
    }
    @keyframes snowFall {
      0%   { transform:translate(0,-8vh) rotate(0deg); opacity:0 }
      8%   { opacity:0.8 }
      100% { transform:translate(18px,108vh) rotate(540deg); opacity:0 }
    }
    @keyframes bolt { 0%,82%,86%,90%,100%{opacity:0} 83%,88%{opacity:1} }
    @keyframes spinOrbit { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
    @keyframes fogDrift  { from{transform:translateX(0)} to{transform:translateX(40px)} }
    @keyframes orbPulse  { 0%,100%{transform:scale(1);opacity:0.8} 50%{transform:scale(1.12);opacity:1} }
    @keyframes float     { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-9px)} }
    @keyframes slideUp   { from{opacity:0;transform:translateY(22px)} to{opacity:1;transform:translateY(0)} }
    @keyframes slideLeft { from{opacity:0;transform:translateX(40px)} to{opacity:1;transform:translateX(0)} }
    @keyframes slideRight{ from{opacity:0;transform:translateX(-40px)} to{opacity:1;transform:translateX(0)} }
    @keyframes spin      { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
    @keyframes radarPing { 0%{transform:scale(0.3);opacity:0.9} 100%{transform:scale(2.5);opacity:0} }
    @keyframes glowPulse { 0%,100%{opacity:0.6} 50%{opacity:1} }
    @keyframes vibrate   { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-3px)} 40%{transform:translateX(3px)} 60%{transform:translateX(-2px)} 80%{transform:translateX(2px)} }
    @keyframes rainDropAnim {
      0%   { transform:translateY(0);   opacity:0 }
      15%  { opacity:1 }
      85%  { opacity:0.9 }
      100% { transform:translateY(12px); opacity:0 }
    }
    @keyframes fadeInScale {
      from { opacity:0; transform:scale(0.96) }
      to   { opacity:1; transform:scale(1) }
    }
  `}</style>
);

// ─── GLASS ────────────────────────────────────────────────────────────────────
const Glass = ({ children, style={}, onClick }) => (
  <div onClick={onClick} style={{
    background:"rgba(255,255,255,0.09)",
    backdropFilter:"blur(28px) saturate(200%)",
    WebkitBackdropFilter:"blur(28px) saturate(200%)",
    border:"1px solid rgba(255,255,255,0.14)",
    borderRadius:24, ...style,
  }}>{children}</div>
);

// ─── PARTICLES ────────────────────────────────────────────────────────────────
function Particles({ type }) {
  const p = useRef(null);
  if (!p.current) {
    p.current = {
      rain:    Array.from({length:22},(_,i)=>({ x:(i*4.7)%100, y:(i*9.1)%60, d:1.1+(i%4)*0.25, delay:(i*0.18)%1.8 })),
      snow:    Array.from({length:16},(_,i)=>({ x:(i*6.3)%100, y:(i*11)%70,  d:3+(i%3),        delay:(i*0.3)%2.5  })),
      thunder: Array.from({length:5}, (_,i)=>({ x:15+i*17,     y:8+(i%2)*12, delay:i*0.9       })),
    };
  }
  return (
    <div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0,overflow:"hidden"}}>
      {type==="rain"    && p.current.rain.map((q,i)    => <div key={i} style={{position:"absolute",left:`${q.x}%`,top:`${q.y}%`,width:1.5,height:18,background:"rgba(147,197,253,0.4)",borderRadius:1,animation:`rainFall ${q.d}s linear ${q.delay}s infinite`}}/>)}
      {type==="snow"    && p.current.snow.map((q,i)    => <div key={i} style={{position:"absolute",left:`${q.x}%`,top:`${q.y}%`,width:5,height:5,borderRadius:"50%",background:"rgba(255,255,255,0.6)",animation:`snowFall ${q.d}s ease-in-out ${q.delay}s infinite`}}/>)}
      {type==="thunder" && p.current.thunder.map((q,i) => <div key={i} style={{position:"absolute",left:`${q.x}%`,top:`${q.y}%`,width:0,height:0,borderLeft:"6px solid transparent",borderRight:"6px solid transparent",borderBottom:"28px solid rgba(167,139,250,0.5)",animation:`bolt 4s ease ${q.delay}s infinite`,filter:"drop-shadow(0 0 8px rgba(167,139,250,0.8))"}}/>)}
      {type==="clear"   && <div style={{position:"absolute",top:"12%",right:"8%",width:120,height:120,animation:"spinOrbit 25s linear infinite",transformOrigin:"60px 60px"}}>{[0,45,90,135,180,225,270,315].map((a,i)=><div key={i} style={{position:"absolute",top:60,left:60,width:40,height:1.5,background:"rgba(251,191,36,0.22)",borderRadius:1,transformOrigin:"0 50%",transform:`rotate(${a}deg) translateX(28px)`}}/>)}</div>}
      {type==="fog"     && Array.from({length:4}).map((_,i)=><div key={i} style={{position:"absolute",left:`${-10+i*30}%`,top:`${25+i*12}%`,width:"50%",height:40,background:"rgba(148,163,184,0.08)",borderRadius:20,filter:"blur(20px)",animation:`fogDrift ${8+i*2}s ease-in-out ${i*1.5}s infinite alternate`}}/>)}
    </div>
  );
}

function AmbientOrbs({ theme }) {
  return (
    <div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0}}>
      <div style={{position:"absolute",top:"-15%",right:"-8%",width:"60%",height:"55%",borderRadius:"50%",background:`radial-gradient(circle, ${theme.orb1} 0%, transparent 70%)`,filter:"blur(50px)",animation:"orbPulse 8s ease-in-out infinite"}}/>
      <div style={{position:"absolute",bottom:"5%",left:"-12%",width:"65%",height:"55%",borderRadius:"50%",background:`radial-gradient(circle, ${theme.orb2} 0%, transparent 70%)`,filter:"blur(60px)",animation:"orbPulse 10s ease-in-out 2s infinite alternate"}}/>
    </div>
  );
}

// ─── SVG WEATHER ICONS ────────────────────────────────────────────────────────
function WeatherIcon({ condition, size=80 }) {
  const f = { display:"block", filter:"drop-shadow(0 8px 32px rgba(0,0,0,0.2))" };
  if (condition==="clear") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <circle cx="40" cy="40" r="18" fill="#FCD34D" opacity="0.95"/>
      <circle cx="40" cy="40" r="24" fill="#FDE68A" opacity="0.3"/>
      {[0,45,90,135,180,225,270,315].map((a,i)=>{const r=a*Math.PI/180;return<line key={i} x1={40+28*Math.cos(r)} y1={40+28*Math.sin(r)} x2={40+36*Math.cos(r)} y2={40+36*Math.sin(r)} stroke="#FCD34D" strokeWidth="2.5" strokeLinecap="round"/>;})}
    </svg>
  );
  if (condition==="night") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <path d="M52 44c-10 0-18-8-18-18 0-3.5.9-6.8 2.5-9.6C24.8 18.9 16 28.5 16 40c0 13.3 10.7 24 24 24 10.2 0 18.9-6.4 22.4-15.4-3.2 1-6.6 1.4-10.4-4.6z" fill="white" opacity="0.92"/>
      <circle cx="56" cy="16" r="2.5" fill="white" opacity="0.5"/>
      <circle cx="64" cy="28" r="1.5" fill="white" opacity="0.35"/>
      <circle cx="48" cy="10" r="1.5" fill="white" opacity="0.4"/>
    </svg>
  );
  if (condition==="rain") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <ellipse cx="30" cy="28" rx="16" ry="13" fill="white" opacity="0.75"/>
      <ellipse cx="46" cy="25" rx="19" ry="15" fill="white" opacity="0.85"/>
      <ellipse cx="55" cy="31" rx="13" ry="11" fill="white" opacity="0.7"/>
      {[[28,50],[38,54],[48,50],[33,60],[43,64],[53,60]].map(([x,y],i)=><line key={i} x1={x} y1={y} x2={x-3} y2={y+10} stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" style={{animation:`rainDropAnim ${0.8+i*0.15}s ease-in ${i*0.12}s infinite`}}/>)}
    </svg>
  );
  if (condition==="snow") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <ellipse cx="30" cy="28" rx="16" ry="13" fill="white" opacity="0.75"/>
      <ellipse cx="46" cy="25" rx="19" ry="15" fill="white" opacity="0.85"/>
      <ellipse cx="55" cy="31" rx="13" ry="11" fill="white" opacity="0.7"/>
      {[[28,54],[40,50],[52,54],[34,64],[46,62]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="3" fill="white" opacity="0.9"/><line x1={x-5} y1={y} x2={x+5} y2={y} stroke="white" strokeWidth="1.2" opacity="0.5"/><line x1={x} y1={y-5} x2={x} y2={y+5} stroke="white" strokeWidth="1.2" opacity="0.5"/></g>)}
    </svg>
  );
  if (condition==="thunder") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <ellipse cx="28" cy="26" rx="15" ry="12" fill="#94A3B8" opacity="0.8"/>
      <ellipse cx="44" cy="23" rx="18" ry="14" fill="#94A3B8" opacity="0.9"/>
      <ellipse cx="54" cy="29" rx="13" ry="11" fill="#94A3B8" opacity="0.75"/>
      <path d="M43 38 L36 52 L42 52 L35 66 L50 47 L44 47 L50 38 Z" fill="#FDE047" opacity="0.95" style={{filter:"drop-shadow(0 0 6px rgba(253,224,71,0.7))"}}/>
    </svg>
  );
  if (condition==="fog") return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      {[16,28,22,34,28].map((y,i)=><line key={i} x1={8+i*2} y1={y+i*4} x2={72-i*2} y2={y+i*4} stroke="white" strokeWidth="3" strokeLinecap="round" opacity={0.5-i*0.07}/>)}
    </svg>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" style={f}>
      <circle cx="24" cy="26" r="13" fill="#FCD34D" opacity="0.85"/>
      {[0,60,120,180,240,300].map((a,i)=>{const r=a*Math.PI/180;return<line key={i} x1={24+17*Math.cos(r)} y1={26+17*Math.sin(r)} x2={24+22*Math.cos(r)} y2={26+22*Math.sin(r)} stroke="#FCD34D" strokeWidth="2" strokeLinecap="round" opacity="0.7"/>;})}
      <ellipse cx="38" cy="40" rx="16" ry="12" fill="white" opacity="0.7"/>
      <ellipse cx="52" cy="37" rx="18" ry="14" fill="white" opacity="0.9"/>
      <ellipse cx="60" cy="42" rx="12" ry="10" fill="white" opacity="0.8"/>
      <rect x="28" y="42" width="44" height="12" rx="6" fill="white" opacity="0.85"/>
    </svg>
  );
}

// ─── API KEY SETUP SCREEN ─────────────────────────────────────────────────────
function ApiKeySetup({ onSave }) {
  const [key, setKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");

  const test = async () => {
    if (!key.trim()) return;
    setTesting(true); setError("");
    try {
      const r = await fetch(`${OWM}/weather?q=Paris&appid=${key.trim()}&units=metric`);
      if (r.status === 401) { setError("Clé invalide — vérifie sur openweathermap.org"); return; }
      if (!r.ok) { setError("Erreur réseau, réessaie"); return; }
      onSave(key.trim());
    } catch { setError("Impossible de joindre l'API"); }
    finally { setTesting(false); }
  };

  return (
    <div style={{
      minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center",
      background:"linear-gradient(155deg, #062040 0%, #0d3d70 50%, #1565a8 100%)",
      fontFamily:"-apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
      padding:24,
    }}>
      <AmbientOrbs theme={{ orb1:"rgba(251,191,36,0.18)", orb2:"rgba(59,130,246,0.12)" }}/>
      <Particles type="clear"/>
      <div style={{position:"relative",zIndex:10,width:"100%",maxWidth:400}}>
        <Glass style={{padding:32, animation:"fadeInScale 0.5s cubic-bezier(0.16,1,0.3,1)"}}>

          {/* Logo */}
          <div style={{textAlign:"center",marginBottom:32}}>
            <div style={{display:"flex",justifyContent:"center",marginBottom:16}}>
              <WeatherIcon condition="clear" size={72}/>
            </div>
            <h1 style={{color:"white",fontSize:26,fontWeight:700,marginBottom:6}}>Météo</h1>
            <p style={{color:"rgba(255,255,255,0.5)",fontSize:14}}>Données temps réel • Radar satellite</p>
          </div>

          {/* Steps */}
          <div style={{marginBottom:28}}>
            {[
              { n:"1", title:"Créer un compte gratuit", url:"https://openweathermap.org/api", label:"openweathermap.org →" },
              { n:"2", title:"Aller dans My API Keys", url:"https://home.openweathermap.org/api_keys", label:"Générer une clé" },
              { n:"3", title:"Coller ta clé ci-dessous", url:null, label:null },
            ].map(s => (
              <div key={s.n} style={{display:"flex",gap:14,alignItems:"flex-start",marginBottom:18}}>
                <div style={{width:28,height:28,borderRadius:"50%",background:"rgba(255,255,255,0.15)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:12,fontWeight:700,color:"white"}}>{s.n}</div>
                <div>
                  <p style={{color:"white",fontSize:13,fontWeight:600,marginBottom:3}}>{s.title}</p>
                  {s.url && <a href={s.url} target="_blank" rel="noreferrer" style={{color:"#60a5fa",fontSize:12,textDecoration:"none"}}>{s.label}</a>}
                </div>
              </div>
            ))}
          </div>

          {/* Input */}
          <div style={{background:"rgba(0,0,0,0.25)",borderRadius:16,padding:"14px 16px",marginBottom:12,display:"flex",alignItems:"center",gap:10,border:"1px solid rgba(255,255,255,0.1)"}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="2" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <input
              value={key}
              onChange={e => setKey(e.target.value)}
              onKeyDown={e => e.key==="Enter" && test()}
              placeholder="ex: a1b2c3d4e5f6789abc…"
              type="password"
              style={{flex:1,background:"transparent",border:"none",outline:"none",color:"white",fontSize:13,fontFamily:"monospace"}}
            />
          </div>

          {error && <p style={{color:"#f87171",fontSize:12,marginBottom:12,paddingLeft:4}}>{error}</p>}

          <button onClick={test} disabled={!key.trim()||testing} style={{
            width:"100%",padding:"14px",borderRadius:16,border:"none",cursor:key.trim()&&!testing?"pointer":"not-allowed",
            background: key.trim() ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.06)",
            color: key.trim() ? "white" : "rgba(255,255,255,0.3)",
            fontSize:14,fontWeight:600,transition:"all 0.2s",
            display:"flex",alignItems:"center",justifyContent:"center",gap:8,
          }}>
            {testing
              ? <><div style={{width:16,height:16,borderRadius:"50%",border:"2px solid rgba(255,255,255,0.2)",borderTopColor:"white",animation:"spin 0.8s linear infinite"}}/> Test en cours…</>
              : "Valider et continuer →"
            }
          </button>

          <p style={{color:"rgba(255,255,255,0.25)",fontSize:11,textAlign:"center",marginTop:16,lineHeight:1.6}}>
            Gratuit · 60 appels/min · Clé active en ~10 min après création
          </p>
        </Glass>
      </div>
    </div>
  );
}

// ─── ALERT BANNER ─────────────────────────────────────────────────────────────
function AlertBanner({ alerts, onDismiss }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (alerts?.length) {
      setVisible(false);
      const t = setTimeout(() => {
        setVisible(true);
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      }, 800);
      return () => clearTimeout(t);
    } else setVisible(false);
  }, [alerts]);

  if (!alerts?.length || !visible) return null;
  const alert = alerts[0];
  const severe = alert.event?.toLowerCase().includes("extrême") || alert.event?.toLowerCase().includes("rouge");
  const c = severe
    ? { bg:"rgba(239,68,68,0.18)", border:"rgba(239,68,68,0.35)", dot:"#ef4444" }
    : { bg:"rgba(251,191,36,0.18)", border:"rgba(251,191,36,0.35)", dot:"#fbbf24" };

  return (
    <div style={{ background:c.bg, border:`1px solid ${c.border}`, borderRadius:18, padding:"14px 16px",
      display:"flex", alignItems:"flex-start", gap:12, animation:"slideUp 0.4s cubic-bezier(0.16,1,0.3,1)" }}>
      <div style={{position:"relative",marginTop:3,flexShrink:0}}>
        <div style={{width:10,height:10,borderRadius:"50%",background:c.dot}}/>
        <div style={{position:"absolute",inset:-3,borderRadius:"50%",border:`2px solid ${c.dot}`,animation:"radarPing 1.5s ease infinite"}}/>
      </div>
      <div style={{flex:1}}>
        <p style={{color:"white",fontSize:13,fontWeight:700,marginBottom:3}}>⚠️ {alert.event || "Alerte météo"}</p>
        <p style={{color:"rgba(255,255,255,0.65)",fontSize:12,lineHeight:1.5}}>{alert.description?.slice(0,180) || "Conditions météo inhabituelles. Restez informé."}</p>
      </div>
      <button onClick={onDismiss} style={{background:"none",border:"none",cursor:"pointer",color:"rgba(255,255,255,0.4)",fontSize:18,lineHeight:1,padding:"0 0 0 4px",flexShrink:0}}>×</button>
    </div>
  );
}

// ─── HERO ─────────────────────────────────────────────────────────────────────
function WeatherHero({ data, theme, anim }) {
  const condition = owmIconToCondition(data.condition.icon);
  const fmt = (ts) => {
    const d = new Date((ts + data.timezone) * 1000);
    return d.toUTCString().slice(17,22);
  };
  return (
    <div style={{textAlign:"center",paddingTop:4,animation:`${anim} 0.55s cubic-bezier(0.16,1,0.3,1)`}}>
      <p style={{color:"rgba(255,255,255,0.45)",fontSize:12,fontWeight:600,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:3}}>{data.country}</p>
      <h1 style={{color:"white",fontSize:26,fontWeight:700,textShadow:"0 2px 24px rgba(0,0,0,0.35)",marginBottom:20}}>{data.name}</h1>
      <div style={{display:"flex",justifyContent:"center",marginBottom:6,animation:"float 5s ease-in-out infinite"}}>
        <WeatherIcon condition={condition} size={90}/>
      </div>
      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"center",marginBottom:4}}>
        <span style={{fontSize:108,fontWeight:100,color:"white",lineHeight:1,letterSpacing:"-5px",textShadow:"0 4px 40px rgba(0,0,0,0.2)"}}>{data.temp}</span>
        <span style={{fontSize:34,color:"rgba(255,255,255,0.6)",fontWeight:300,marginTop:14}}>°C</span>
      </div>
      <p style={{color:"rgba(255,255,255,0.8)",fontSize:16,fontWeight:500,textTransform:"capitalize",marginBottom:3}}>{data.condition.desc}</p>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:13}}>Ressenti {data.feels}° · {data.min}° / {data.max}°</p>
      <p style={{color:"rgba(255,255,255,0.25)",fontSize:11,marginTop:6}}>
        🕐 Màj {new Date(data.updatedAt).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}
      </p>
    </div>
  );
}

// ─── HOURLY ───────────────────────────────────────────────────────────────────
function HourlyForecast({ data }) {
  return (
    <Glass style={{padding:"16px 4px 12px"}}>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:12,paddingLeft:18}}>Heure par heure</p>
      <div data-hscroll="1" style={{display:"flex",gap:2,overflowX:"auto",paddingInline:8}}>
        {data.hourly.map((s,i) => (
          <div key={i} style={{display:"flex",flexDirection:"column",alignItems:"center",gap:6,minWidth:58,padding:"10px 4px",borderRadius:18,background:i===0?"rgba(255,255,255,0.17)":"transparent",transition:"background 0.2s"}}>
            <span style={{color:"rgba(255,255,255,0.5)",fontSize:11,fontWeight:600}}>{s.time}</span>
            <WeatherIcon condition={s.condition} size={28}/>
            <span style={{color:"white",fontSize:13,fontWeight:600}}>{s.temp}°</span>
            {s.pop > 5 && <span style={{color:"#93c5fd",fontSize:10,fontWeight:700}}>{s.pop}%</span>}
          </div>
        ))}
      </div>
    </Glass>
  );
}

// ─── DAILY ────────────────────────────────────────────────────────────────────
function DailyForecast({ data }) {
  const allT = data.daily.flatMap(d=>[d.min,d.max]);
  const gMin = Math.min(...allT), gMax = Math.max(...allT);
  return (
    <Glass style={{padding:"16px 20px"}}>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:10}}>Prévisions 5 jours</p>
      {data.daily.map((d,i) => {
        const bL = ((d.min-gMin)/(gMax-gMin+1))*100;
        const bW = Math.max(((d.max-d.min)/(gMax-gMin+1))*100, 10);
        return (
          <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 0",borderTop:i>0?"1px solid rgba(255,255,255,0.07)":"none"}}>
            <span style={{color:"white",fontSize:13,fontWeight:500,width:34}}>{d.day}</span>
            <div style={{width:28,display:"flex",justifyContent:"center"}}><WeatherIcon condition={d.condition} size={22}/></div>
            <span style={{color:"#93c5fd",fontSize:11,fontWeight:700,width:26,textAlign:"right"}}>{d.pop>0?`${d.pop}%`:""}</span>
            <span style={{color:"rgba(255,255,255,0.38)",fontSize:12,width:26,textAlign:"right"}}>{d.min}°</span>
            <div style={{flex:1,height:5,borderRadius:3,background:"rgba(255,255,255,0.1)",position:"relative"}}>
              <div style={{position:"absolute",height:"100%",borderRadius:3,background:"linear-gradient(90deg,#60a5fa,#fbbf24)",left:`${bL}%`,width:`${bW}%`,transition:"all 0.6s ease"}}/>
            </div>
            <span style={{color:"white",fontSize:13,fontWeight:600,width:26}}>{d.max}°</span>
          </div>
        );
      })}
    </Glass>
  );
}

// ─── SUNSET ───────────────────────────────────────────────────────────────────
function SunsetCard({ data }) {
  const now = new Date();
  const nowSecs = now.getHours()*3600 + now.getMinutes()*60;
  // Convert OWM Unix timestamps to local-day seconds via timezone offset
  const toLocalSecs = (ts) => {
    const d = new Date((ts + data.timezone) * 1000);
    return d.getUTCHours()*3600 + d.getUTCMinutes()*60;
  };
  const riseSecs = toLocalSecs(data.sunrise);
  const setSecs  = toLocalSecs(data.sunset);
  const pct = Math.max(0, Math.min(1, (nowSecs - riseSecs) / (setSecs - riseSecs)));
  const isDark = nowSecs < riseSecs || nowSecs > setSecs;
  const fmt = (ts) => {
    const d = new Date((ts + data.timezone) * 1000);
    return `${d.getUTCHours()}h${String(d.getUTCMinutes()).padStart(2,"0")}`;
  };
  const W=280, H=110, cx=W/2, cy=H+10, r=H-10;
  const angle = Math.PI - pct*Math.PI;
  const sx = cx+r*Math.cos(angle), sy = cy+r*Math.sin(angle);

  return (
    <Glass style={{padding:"18px 20px"}}>
      <p style={{color:"rgba(255,255,255,0.45)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:16}}>Lever & Coucher</p>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{display:"block"}}>
        <defs>
          <linearGradient id="skyG" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor={isDark?"#0a0818":"#1565a8"}/>
            <stop offset="100%" stopColor={isDark?"#1a1035":"#fbbf24"} stopOpacity="0.3"/>
          </linearGradient>
          <filter id="sunGlow"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs>
        <path d={`M0,${H} Q${cx},${cy-r*1.1} ${W},${H} Z`} fill="url(#skyG)" opacity="0.4"/>
        <path d={`M${cx-r},${cy} A${r},${r} 0 0,1 ${cx+r},${cy}`} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="1.5" strokeDasharray="4,6"/>
        {pct>0&&pct<1&&<path d={`M${cx-r},${cy} A${r},${r} 0 0,1 ${sx},${sy}`} fill="none" stroke="rgba(251,191,36,0.5)" strokeWidth="2" strokeLinecap="round"/>}
        {!isDark&&pct>=0&&pct<=1&&<g filter="url(#sunGlow)"><circle cx={sx} cy={sy} r="10" fill="#fbbf24" opacity="0.9"/><circle cx={sx} cy={sy} r="14" fill="rgba(251,191,36,0.25)"/></g>}
        {isDark&&<text x={cx} y={H/2} textAnchor="middle" fontSize="22">🌙</text>}
        <line x1="0" y1={cy} x2={W} y2={cy} stroke="rgba(255,255,255,0.12)" strokeWidth="1"/>
      </svg>
      <div style={{display:"flex",justifyContent:"space-between",marginTop:8}}>
        <div style={{textAlign:"center"}}><p style={{color:"rgba(255,255,255,0.4)",fontSize:10,marginBottom:2}}>LEVER</p><p style={{color:"white",fontSize:14,fontWeight:600}}>{fmt(data.sunrise)}</p></div>
        <div style={{textAlign:"center"}}><p style={{color:"rgba(255,255,255,0.6)",fontSize:11,fontWeight:500}}>{isDark?"☽ Nuit":`${Math.round(pct*100)}% de la journée`}</p></div>
        <div style={{textAlign:"center"}}><p style={{color:"rgba(255,255,255,0.4)",fontSize:10,marginBottom:2}}>COUCHER</p><p style={{color:"white",fontSize:14,fontWeight:600}}>{fmt(data.sunset)}</p></div>
      </div>
    </Glass>
  );
}

// ─── AQI ──────────────────────────────────────────────────────────────────────
function AQICard({ aqi }) {
  if (!aqi) return (
    <Glass style={{padding:"18px 20px"}}>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>💨 Qualité de l'air</p>
      <p style={{color:"rgba(255,255,255,0.35)",fontSize:13}}>Données indisponibles pour cette ville</p>
    </Glass>
  );
  const cfg = getAQICfg(aqi.index);
  const pct = ((aqi.index-1)/4)*100;
  return (
    <Glass style={{padding:"18px 20px"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
        <div>
          <p style={{color:"rgba(255,255,255,0.45)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:4}}>💨 Qualité de l'air</p>
          <p style={{color:"white",fontSize:24,fontWeight:700}}>IQA {aqi.index} <span style={{fontSize:14,fontWeight:500,color:cfg.color}}>{cfg.label}</span></p>
        </div>
        <div style={{width:48,height:48,borderRadius:"50%",background:cfg.bg,border:`2px solid ${cfg.color}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,animation:"glowPulse 3s ease infinite"}}>
          {aqi.index<=2?"😊":aqi.index===3?"😐":"😷"}
        </div>
      </div>
      <div style={{height:6,borderRadius:3,background:"rgba(255,255,255,0.1)",marginBottom:14,overflow:"hidden"}}>
        <div style={{height:"100%",borderRadius:3,width:`${pct}%`,background:"linear-gradient(90deg,#4ade80,#fbbf24,#ef4444)",transition:"width 0.8s cubic-bezier(0.16,1,0.3,1)"}}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
        {[{l:"PM2.5",v:aqi.pm25},{l:"PM10",v:aqi.pm10},{l:"NO₂",v:aqi.no2},{l:"O₃",v:aqi.o3}].map(p=>(
          <div key={p.l} style={{background:"rgba(255,255,255,0.06)",borderRadius:12,padding:"8px 10px"}}>
            <p style={{color:"rgba(255,255,255,0.4)",fontSize:10,fontWeight:600,marginBottom:3}}>{p.l}</p>
            <p style={{color:"white",fontSize:15,fontWeight:600}}>{p.v} <span style={{fontSize:10,color:"rgba(255,255,255,0.35)"}}>μg/m³</span></p>
          </div>
        ))}
      </div>
    </Glass>
  );
}

// ─── RADAR MAP (Leaflet + RainViewer) ────────────────────────────────────────
function RadarMap({ lat, lon }) {
  const mapRef   = useRef(null);
  const leafRef  = useRef(null);
  const layerRef = useRef(null);
  const tsRef    = useRef([]);
  const frameRef = useRef(0);
  const timerRef = useRef(null);
  const [timestamps, setTimestamps] = useState([]);
  const [frameIdx,   setFrameIdx]   = useState(0);
  const [playing,    setPlaying]     = useState(true);
  const [loading,    setLoading]     = useState(true);

  // Load RainViewer timestamps
  useEffect(() => {
    fetch("https://api.rainviewer.com/public/weather-maps.json")
      .then(r => r.json())
      .then(d => {
        const ts = d.radar.past.map(p => p.time);
        tsRef.current = ts;
        setTimestamps(ts);
        setFrameIdx(ts.length - 1);
      })
      .catch(() => {});
  }, []);

  // Init Leaflet
  useEffect(() => {
    if (!mapRef.current || leafRef.current) return;

    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
    script.onload = () => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      document.head.appendChild(link);

      const L = window.L;
      const map = L.map(mapRef.current, { zoomControl:false, attributionControl:false, dragging:true, scrollWheelZoom:false });
      map.setView([lat, lon], 7);

      L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
        maxZoom:18, subdomains:"abcd",
      }).addTo(map);

      // City marker
      L.circleMarker([lat, lon], { radius:6, color:"white", fillColor:"white", fillOpacity:0.9, weight:2 }).addTo(map);

      leafRef.current = map;
      setLoading(false);
    };
    document.head.appendChild(script);
    return () => { if (leafRef.current) { leafRef.current.remove(); leafRef.current = null; } };
  }, [lat, lon]);

  // Update radar layer
  const showFrame = useCallback((idx) => {
    const map = leafRef.current;
    const ts  = tsRef.current;
    if (!map || !ts.length) return;
    const t = ts[idx] ?? ts[ts.length-1];
    if (layerRef.current) map.removeLayer(layerRef.current);
    layerRef.current = window.L.tileLayer(
      `https://tilecache.rainviewer.com/v2/radar/${t}/512/{z}/{x}/{y}/2/1_1.png`,
      { opacity:0.7, maxZoom:18 }
    ).addTo(map);
    setFrameIdx(idx);
    frameRef.current = idx;
  }, []);

  useEffect(() => {
    if (!timestamps.length || !leafRef.current) return;
    showFrame(timestamps.length - 1);
  }, [timestamps, showFrame]);

  // Auto-play animation
  useEffect(() => {
    if (!playing || !timestamps.length) return;
    timerRef.current = setInterval(() => {
      const next = (frameRef.current + 1) % tsRef.current.length;
      showFrame(next);
    }, 700);
    return () => clearInterval(timerRef.current);
  }, [playing, timestamps, showFrame]);

  const ts = timestamps[frameIdx];
  const fmtTs = ts ? new Date(ts * 1000).toLocaleTimeString("fr-FR", { hour:"2-digit", minute:"2-digit" }) : "--:--";

  return (
    <Glass style={{padding:"18px 20px"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <div>
          <p style={{color:"rgba(255,255,255,0.45)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:2}}>🛰️ Radar précipitations</p>
          <p style={{color:"rgba(255,255,255,0.3)",fontSize:11}}>Source : RainViewer · Satellite réel</p>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:6,background:"rgba(0,0,0,0.3)",borderRadius:12,padding:"5px 10px"}}>
          <div style={{width:6,height:6,borderRadius:"50%",background:"#ef4444",animation:"glowPulse 1.2s ease infinite"}}/>
          <span style={{color:"white",fontSize:10,fontWeight:700}}>LIVE</span>
        </div>
      </div>

      {/* Map */}
      <div style={{position:"relative",borderRadius:18,overflow:"hidden",height:220}}>
        <div ref={mapRef} style={{width:"100%",height:"100%"}}/>
        {loading && (
          <div style={{position:"absolute",inset:0,background:"rgba(9,21,32,0.85)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:10}}>
            <div style={{width:28,height:28,borderRadius:"50%",border:"2px solid rgba(255,255,255,0.15)",borderTopColor:"rgba(255,255,255,0.8)",animation:"spin 0.8s linear infinite"}}/>
            <p style={{color:"rgba(255,255,255,0.4)",fontSize:12}}>Chargement carte…</p>
          </div>
        )}
      </div>

      {/* Controls */}
      {timestamps.length > 0 && (
        <div style={{marginTop:14,display:"flex",alignItems:"center",gap:10}}>
          <button onClick={() => { setPlaying(p=>!p); }} style={{
            background:"rgba(255,255,255,0.12)",border:"none",cursor:"pointer",
            color:"white",borderRadius:12,padding:"6px 14px",fontSize:13,fontWeight:600,
            display:"flex",alignItems:"center",gap:6,
          }}>
            {playing ? "⏸" : "▶"} {playing ? "Pause" : "Lecture"}
          </button>

          <div data-hscroll="1" style={{flex:1,display:"flex",gap:3,overflowX:"auto"}}>
            {timestamps.map((t,i) => (
              <button key={t} onClick={()=>{setPlaying(false);showFrame(i);}} style={{
                flexShrink:0, width:28, height:6, borderRadius:3, border:"none", cursor:"pointer",
                background: i===frameIdx ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.2)",
                transition:"background 0.2s",
              }}/>
            ))}
          </div>

          <span style={{color:"rgba(255,255,255,0.45)",fontSize:11,fontWeight:600,flexShrink:0}}>{fmtTs}</span>
        </div>
      )}

      {/* Legend */}
      <div style={{marginTop:12,display:"flex",alignItems:"center",gap:8}}>
        <p style={{color:"rgba(255,255,255,0.3)",fontSize:10}}>Intensité :</p>
        <div style={{flex:1,height:4,borderRadius:2,background:"linear-gradient(90deg,#60a5fa,#4ade80,#fbbf24,#f97316,#ef4444)"}}/>
        <p style={{color:"rgba(255,255,255,0.3)",fontSize:10}}>Faible → Extrême</p>
      </div>
    </Glass>
  );
}

// ─── DETAILS ─────────────────────────────────────────────────────────────────
function DetailCard({ emoji, label, value, sub }) {
  return (
    <Glass style={{padding:"15px 16px",display:"flex",flexDirection:"column",gap:7}}>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase"}}>{emoji} {label}</p>
      <p style={{color:"white",fontSize:22,fontWeight:600,lineHeight:1}}>{value}</p>
      <p style={{color:"rgba(255,255,255,0.38)",fontSize:11}}>{sub}</p>
    </Glass>
  );
}
function WeatherDetails({ data }) {
  const kmh = Math.round(data.wind.speed*3.6);
  const vis = data.visibility>=10000?"10+ km":`${(data.visibility/1000).toFixed(1)} km`;
  const dew = Math.round(data.temp-((100-data.humidity)/5));
  return (
    <div>
      <p style={{color:"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:12}}>Conditions actuelles</p>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
        <DetailCard emoji="💧" label="Humidité"    value={`${data.humidity}%`}        sub={data.humidity>70?"Élevée":data.humidity<30?"Faible":"Normale"}/>
        <DetailCard emoji="💨" label="Vent"         value={`${kmh} km/h`}              sub={`Direction ${getWindDir(data.wind.deg)}`}/>
        <DetailCard emoji="👁️" label="Visibilité"  value={vis}                         sub={data.visibility<2000?"Réduite":"Bonne"}/>
        <DetailCard emoji="🌡️" label="Pression"    value={`${data.pressure} hPa`}      sub={data.pressure>1013?"Anticyclone":"Dépression"}/>
        <DetailCard emoji="🌡" label="Ressenti"    value={`${data.feels}°`}             sub={data.feels<data.temp?"Effet du vent":"Chaleur perçue"}/>
        <DetailCard emoji="💦" label="Point rosée" value={`${dew}°`}                   sub={data.humidity>75?"Air très humide":"Air sec"}/>
      </div>
    </div>
  );
}

// ─── SEARCH ───────────────────────────────────────────────────────────────────
function SearchBar({ onSearch, loading: busy }) {
  const [q,    setQ]    = useState("");
  const [open, setOpen] = useState(false);
  const suggestions = ["Paris","Lyon","Marseille","Tokyo","New York","Londres","Dubaï","Marrakech","Montréal","Berlin","Sydney","Bangkok"]
    .filter(c => c.toLowerCase().includes(q.toLowerCase()) && q.length > 0);

  const submit = () => { if (q.trim()) { onSearch(q.trim()); setQ(""); setOpen(false); } };

  return (
    <div style={{position:"relative",width:"100%"}}>
      <Glass style={{borderRadius:18,padding:"10px 16px",display:"flex",alignItems:"center",gap:10}}>
        {busy
          ? <div style={{width:15,height:15,borderRadius:"50%",border:"2px solid rgba(255,255,255,0.2)",borderTopColor:"rgba(255,255,255,0.7)",animation:"spin 0.8s linear infinite",flexShrink:0}}/>
          : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        }
        <input value={q} onChange={e=>{setQ(e.target.value);setOpen(true)}}
          onFocus={()=>setOpen(true)} onKeyDown={e=>e.key==="Enter"&&submit()}
          placeholder="Ajouter une ville…"
          style={{flex:1,background:"transparent",border:"none",outline:"none",color:"rgba(255,255,255,0.85)",fontSize:13,fontWeight:500,fontFamily:"inherit"}}
        />
        {q && <button onClick={()=>{setQ("");setOpen(false);}} style={{background:"none",border:"none",cursor:"pointer",color:"rgba(255,255,255,0.35)",fontSize:16,lineHeight:1}}>×</button>}
      </Glass>
      {open && suggestions.length>0 && (
        <Glass style={{position:"absolute",top:"calc(100% + 6px)",left:0,right:0,borderRadius:18,overflow:"hidden",zIndex:100}}>
          {suggestions.map((c,i)=>(
            <button key={c} onClick={()=>{onSearch(c);setQ("");setOpen(false);}}
              style={{display:"block",width:"100%",padding:"11px 16px",background:"transparent",border:"none",cursor:"pointer",color:"rgba(255,255,255,0.8)",textAlign:"left",fontSize:13,fontWeight:500,fontFamily:"inherit",borderTop:i>0?"1px solid rgba(255,255,255,0.07)":"none",transition:"background 0.15s"}}
              onMouseEnter={e=>e.target.style.background="rgba(255,255,255,0.1)"}
              onMouseLeave={e=>e.target.style.background="transparent"}
            >{c}</button>
          ))}
        </Glass>
      )}
      {open && <div onClick={()=>setOpen(false)} style={{position:"fixed",inset:0,zIndex:50}}/>}
    </div>
  );
}

// ─── DOT NAV ─────────────────────────────────────────────────────────────────
function DotNav({ count, active }) {
  return (
    <div style={{display:"flex",gap:6,justifyContent:"center"}}>
      {Array.from({length:count}).map((_,i)=>(
        <div key={i} style={{width:i===active?20:7,height:7,borderRadius:4,background:i===active?"white":"rgba(255,255,255,0.3)",transition:"all 0.35s cubic-bezier(0.16,1,0.3,1)"}}/>
      ))}
    </div>
  );
}

// ─── ERROR CARD ───────────────────────────────────────────────────────────────
function ErrorCard({ msg, onRetry }) {
  return (
    <Glass style={{padding:"24px 20px",textAlign:"center"}}>
      <p style={{fontSize:28,marginBottom:12}}>🌧️</p>
      <p style={{color:"white",fontWeight:600,marginBottom:6}}>{msg}</p>
      {onRetry && <button onClick={onRetry} style={{marginTop:12,background:"rgba(255,255,255,0.15)",border:"none",cursor:"pointer",color:"white",borderRadius:12,padding:"8px 20px",fontSize:13,fontWeight:600}}>Réessayer</button>}
    </Glass>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [apiKey,   setApiKey]   = useState(() => localStorage.getItem("owm_key") || "");
  const [cities,   setCities]   = useState(["Paris"]);
  const [cityData, setCityData] = useState({});   // name → fetched data
  const [idx,      setIdx]      = useState(0);
  const [anim,     setAnim]     = useState("slideUp");
  const [loadingCity, setLoadingCity] = useState(null);
  const [errors,   setErrors]   = useState({});
  const [dismissed,setDismissed]= useState({});

  const touchStart  = useRef(null);
  const touchStartY = useRef(null);
  const swipeLocked = useRef(false);

  // Save API key
  const saveKey = useCallback((k) => {
    localStorage.setItem("owm_key", k);
    setApiKey(k);
  }, []);

  // Fetch a city
  const loadCity = useCallback(async (name, key = apiKey) => {
    setLoadingCity(name);
    setErrors(e => ({ ...e, [name]: null }));
    try {
      const data = await fetchCityData(name, key);
      setCityData(d => ({ ...d, [name]: data }));
    } catch (err) {
      setErrors(e => ({ ...e, [name]: err.message }));
      if (err.message === "Clé API invalide") {
        localStorage.removeItem("owm_key");
        setApiKey("");
      }
    } finally {
      setLoadingCity(null);
    }
  }, [apiKey]);

  // Initial load
  useEffect(() => {
    if (!apiKey) return;
    loadCity("Paris");
    // Try geoloc
    navigator.geolocation?.getCurrentPosition(async (pos) => {
      try {
        const data = await fetchByCoords(pos.coords.latitude, pos.coords.longitude, apiKey);
        if (data.name !== "Paris") {
          setCities(c => c.includes(data.name) ? c : [data.name, ...c]);
          setCityData(d => ({ ...d, [data.name]: data }));
          setIdx(0);
        }
      } catch (_) {}
    });
  }, [apiKey]);

  const addCity = useCallback(async (name) => {
    if (cities.includes(name)) {
      const i = cities.indexOf(name);
      setAnim("slideLeft"); setIdx(i);
      return;
    }
    const newCities = [...cities, name];
    setCities(newCities);
    setAnim("slideLeft");
    setIdx(newCities.length - 1);
    await loadCity(name);
  }, [cities, loadCity]);

  const removeCity = useCallback((name) => {
    const next = cities.filter(c => c !== name);
    setCities(next);
    setCityData(d => { const n={...d}; delete n[name]; return n; });
    setIdx(i => Math.min(i, next.length - 1));
  }, [cities]);

  // Swipe
  const handleTouchStart = (e) => {
    touchStart.current  = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    swipeLocked.current = false;
  };
  const handleTouchMove = (e) => {
    if (touchStart.current===null) return;
    const dx = Math.abs(e.touches[0].clientX - touchStart.current);
    const dy = Math.abs(e.touches[0].clientY - touchStartY.current);
    if (!swipeLocked.current && dx>dy) {
      const el = e.target.closest("[data-hscroll]");
      if (el && el.scrollWidth>el.clientWidth) swipeLocked.current = true;
    }
  };
  const handleTouchEnd = (e) => {
    if (touchStart.current===null || swipeLocked.current) { touchStart.current=null; swipeLocked.current=false; return; }
    const dx = touchStart.current - e.changedTouches[0].clientX;
    const dy = Math.abs((touchStartY.current??0) - e.changedTouches[0].clientY);
    if (Math.abs(dx)>55 && Math.abs(dx)>dy*1.5) {
      if (dx>0 && idx<cities.length-1) { setAnim("slideLeft");  setIdx(i=>i+1); }
      if (dx<0 && idx>0)               { setAnim("slideRight"); setIdx(i=>i-1); }
    }
    touchStart.current=null; swipeLocked.current=false;
  };

  // Show API setup if no key
  if (!apiKey) return (
    <>
      <GlobalCSS/>
      <ApiKeySetup onSave={saveKey}/>
    </>
  );

  const cityName = cities[idx];
  const data     = cityData[cityName];
  const theme    = getTheme(data?.condition?.id);
  const isLoading = loadingCity === cityName || (!data && !errors[cityName]);
  const alertKey  = `${cityName}-alert`;

  // Auto-fetch if missing
  useEffect(() => {
    if (apiKey && cityName && !cityData[cityName] && !errors[cityName] && loadingCity!==cityName) {
      loadCity(cityName);
    }
  }, [cityName, cityData, errors, loadingCity, apiKey, loadCity]);

  return (
    <>
      <GlobalCSS/>
      <div style={{
        minHeight:"100vh", height:"100vh", overflow:"hidden",
        background:`linear-gradient(155deg, ${theme.g1} 0%, ${theme.g2} 45%, ${theme.g3} 100%)`,
        transition:"background 1s cubic-bezier(0.4,0,0.2,1)",
        fontFamily:"-apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
        display:"flex", flexDirection:"column",
      }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <AmbientOrbs theme={theme}/>
        <Particles type={theme.particle}/>

        <div style={{
          position:"relative", zIndex:10,
          flex:1, overflowY:"auto", overflowX:"hidden",
          padding:"52px 14px 32px",
          display:"flex", flexDirection:"column", gap:10,
          maxWidth:440, margin:"0 auto", width:"100%",
        }}>
          {/* Top bar */}
          <div style={{display:"flex",gap:8}}>
            <div style={{flex:1}}>
              <SearchBar onSearch={addCity} loading={!!loadingCity}/>
            </div>
            {cities.length>1 && (
              <Glass style={{borderRadius:18,padding:"10px 14px",display:"flex",alignItems:"center",gap:8}}>
                <button onClick={()=>{if(idx>0){setAnim("slideRight");setIdx(i=>i-1);}}} disabled={idx===0}
                  style={{background:"none",border:"none",cursor:idx===0?"not-allowed":"pointer",color:idx===0?"rgba(255,255,255,0.2)":"white",fontSize:18,padding:0,lineHeight:1}}>‹</button>
                <span style={{color:"rgba(255,255,255,0.5)",fontSize:12,fontWeight:600}}>{idx+1}/{cities.length}</span>
                <button onClick={()=>{if(idx<cities.length-1){setAnim("slideLeft");setIdx(i=>i+1);}}} disabled={idx===cities.length-1}
                  style={{background:"none",border:"none",cursor:idx===cities.length-1?"not-allowed":"pointer",color:idx===cities.length-1?"rgba(255,255,255,0.2)":"white",fontSize:18,padding:0,lineHeight:1}}>›</button>
              </Glass>
            )}
            <button onClick={()=>{ localStorage.removeItem("owm_key"); setApiKey(""); }}
              title="Changer de clé API"
              style={{background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.12)",borderRadius:18,padding:"10px 14px",cursor:"pointer",color:"rgba(255,255,255,0.45)",fontSize:14}}>
              🔑
            </button>
          </div>

          {/* Loading */}
          {isLoading && (
            <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"80px 0",gap:16}}>
              <div style={{width:36,height:36,borderRadius:"50%",border:"2px solid rgba(255,255,255,0.15)",borderTopColor:"rgba(255,255,255,0.8)",animation:"spin 0.85s linear infinite"}}/>
              <p style={{color:"rgba(255,255,255,0.45)",fontSize:13}}>Chargement {cityName}…</p>
            </div>
          )}

          {/* Error */}
          {errors[cityName] && !isLoading && (
            <ErrorCard msg={errors[cityName]} onRetry={() => loadCity(cityName)}/>
          )}

          {/* Content */}
          {data && !isLoading && (
            <div key={`${cityName}-${idx}`} style={{display:"flex",flexDirection:"column",gap:10,animation:`${anim} 0.5s cubic-bezier(0.16,1,0.3,1)`}}>

              {/* Alert */}
              {data.alerts?.length && !dismissed[alertKey] && (
                <AlertBanner alerts={data.alerts} onDismiss={() => setDismissed(d=>({...d,[alertKey]:true}))}/>
              )}

              <WeatherHero data={data} theme={theme} anim={anim}/>
              <div style={{height:4}}/>
              <DotNav count={cities.length} active={idx}/>
              <div style={{height:2}}/>

              <HourlyForecast data={data}/>
              <DailyForecast  data={data}/>
              <SunsetCard     data={data}/>
              <AQICard        aqi={data.aqi}/>
              <RadarMap       lat={data.lat} lon={data.lon}/>
              <WeatherDetails data={data}/>

              {/* Refresh */}
              <button onClick={()=>loadCity(cityName)} style={{
                background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.12)",
                borderRadius:18,padding:"12px",cursor:"pointer",color:"rgba(255,255,255,0.55)",
                fontSize:13,fontWeight:600,transition:"all 0.2s",
              }}
                onMouseEnter={e=>e.currentTarget.style.background="rgba(255,255,255,0.15)"}
                onMouseLeave={e=>e.currentTarget.style.background="rgba(255,255,255,0.08)"}
              >
                ↻ Actualiser les données
              </button>

              {/* Remove */}
              {cities.length>1 && (
                <button onClick={()=>removeCity(cityName)} style={{
                  background:"rgba(239,68,68,0.08)",border:"1px solid rgba(239,68,68,0.2)",
                  borderRadius:18,padding:"12px",cursor:"pointer",color:"rgba(239,68,68,0.65)",
                  fontSize:13,fontWeight:600,transition:"all 0.2s",
                }}
                  onMouseEnter={e=>e.currentTarget.style.background="rgba(239,68,68,0.18)"}
                  onMouseLeave={e=>e.currentTarget.style.background="rgba(239,68,68,0.08)"}
                >
                  Supprimer {cityName}
                </button>
              )}

              <p style={{color:"rgba(255,255,255,0.2)",fontSize:11,textAlign:"center",marginTop:4}}>
                OpenWeatherMap · RainViewer · Swipe pour naviguer
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
