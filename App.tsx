import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import confetti from 'canvas-confetti';
import { 
  getFirebaseUser, createRoom, joinRoom, subscribeToRoom, 
  getRoomQuestions, toggleReady, startGame, submitAnswer, 
  nextQuestion, deleteRoom, removePlayer 
} from './services/firebase';
import { AVATARS, QUIZ_SOURCES, fetchQuizData, renderMath, generatePDF } from './utils/gameUtils';
import { Player, Question, RoomData, ViewState, IncorrectAnswer } from './types';

// --- UI Components (Optimized) ---

const GlassCard = React.memo(({ children, className = '' }: { children?: React.ReactNode, className?: string }) => (
  <div className={`glass-panel rounded-2xl p-6 shadow-xl ${className}`}>
    {children}
  </div>
));

const NeonButton = React.memo(({ 
  children, onClick, variant = 'primary', disabled = false, className = '', type = 'button'
}: { 
  children?: React.ReactNode, onClick?: () => void, variant?: 'primary' | 'secondary' | 'danger' | 'success', disabled?: boolean, className?: string, type?: "button" | "submit" | "reset"
}) => {
  const base = "relative overflow-hidden font-bold py-4 px-6 rounded-xl transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed w-full shadow-lg";
  const styles = {
    primary: "bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/20",
    secondary: "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700",
    danger: "bg-red-600 hover:bg-red-500 text-white shadow-red-500/20",
    success: "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-500/20"
  }[variant];

  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${styles} ${className}`}>
      <span className="relative z-10 flex items-center justify-center gap-2">{children}</span>
    </button>
  );
});

const AvatarSelector = React.memo(({ selected, onSelect }: { selected: string, onSelect: (a: string) => void }) => (
  <div className="grid grid-cols-6 gap-2 bg-slate-900/40 p-3 rounded-xl border border-white/5">
    {AVATARS.map(av => (
      <button 
        key={av} 
        onClick={() => onSelect(av)} 
        className={`aspect-square flex items-center justify-center text-2xl rounded-lg transition-all ${selected === av ? 'bg-blue-600 scale-110 shadow-lg' : 'hover:bg-white/10'}`}
      >
        {av}
      </button>
    ))}
  </div>
));

// --- Main Application ---

const App = () => {
  const [user, setUser] = useState<{ uid: string } | null>(null);
  const [viewState, setViewState] = useState<ViewState>(ViewState.LOADING);
  const [nickname, setNickname] = useState(() => localStorage.getItem('duel_nickname') || '');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('duel_avatar') || '👾');
  const [roomId, setRoomId] = useState('');
  const [roomData, setRoomData] = useState<RoomData | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [incorrectAnswers, setIncorrectAnswers] = useState<IncorrectAnswer[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // Setup related state
  const [setupSubject, setSetupSubject] = useState<string>('math');
  const [setupSubtopic, setSetupSubtopic] = useState<string>('number_system');

  const timerIntervalRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const playSound = useCallback((type: 'correct' | 'wrong' | 'tick' | 'end') => {
    try {
      if (!audioContextRef.current) audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      const now = ctx.currentTime;
      if (type === 'correct') {
        osc.type = 'sine'; osc.frequency.setValueAtTime(600, now); osc.frequency.exponentialRampToValueAtTime(1000, now + 0.1); gain.gain.setValueAtTime(0.15, now); gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3); osc.start(now); osc.stop(now + 0.3);
      } else if (type === 'wrong') {
        osc.type = 'sawtooth'; osc.frequency.setValueAtTime(200, now); osc.frequency.linearRampToValueAtTime(100, now + 0.2); gain.gain.setValueAtTime(0.15, now); gain.gain.linearRampToValueAtTime(0.01, now + 0.2); osc.start(now); osc.stop(now + 0.2);
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    getFirebaseUser().then(u => { setUser(u); setViewState(ViewState.LOBBY); });
  }, []);

  useEffect(() => {
    if (!roomId) return;
    let isMounted = true;
    const loadQuestions = async () => {
      setQuestionsLoading(true);
      try {
        const qs = await getRoomQuestions(roomId);
        if (isMounted) setQuestions(qs);
      } catch (err) { console.error(err); } finally { if (isMounted) setQuestionsLoading(false); }
    };
    loadQuestions();
    return () => { isMounted = false; };
  }, [roomId]);

  useEffect(() => {
    if (!roomData || !user) return;
    // Check if player was kicked
    if (roomData.players && !roomData.players[user.uid]) {
      setRoomData(null);
      setRoomId('');
      setViewState(ViewState.LOBBY);
      setErrorMsg("You were removed from the room.");
      return;
    }

    if (roomData.status === 'waiting') setViewState(ViewState.WAITING_ROOM);
    else if (roomData.status === 'playing') {
      if (questions.length > 0) setViewState(ViewState.GAME_QUESTION);
      else setViewState(ViewState.LOADING); 
    } else if (roomData.status === 'finished') setViewState(ViewState.GAME_OVER);
  }, [roomData?.status, roomData?.players, questions.length, user?.uid]);

  const qIndex = roomData?.currentQuestionIndex ?? -1;
  const currentQ = questions[qIndex] || null;
  const isHost = user && roomData?.hostId === user.uid;
  const totalPlayers = roomData?.players ? Object.keys(roomData.players).length : 0;
  const answeredCount = roomData?.answers ? Object.keys(roomData.answers).length : 0;

  useEffect(() => {
    if (viewState === ViewState.GAME_QUESTION) { setSelectedOption(null); renderMath(); }
  }, [viewState, qIndex]);

  useEffect(() => {
    if (viewState !== ViewState.GAME_QUESTION || !roomData?.questionStartTime) {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      return;
    }
    const updateTimer = () => {
      const elapsed = (Date.now() - roomData.questionStartTime!) / 1000;
      const remaining = Math.max(0, Math.ceil(roomData.questionDuration - elapsed));
      setTimeLeft(remaining);
    };
    timerIntervalRef.current = setInterval(updateTimer, 333);
    updateTimer();
    return () => { if (timerIntervalRef.current) clearInterval(timerIntervalRef.current); };
  }, [viewState, roomData?.questionStartTime, roomData?.questionDuration]);

  useEffect(() => {
    if (!isHost || viewState !== ViewState.GAME_QUESTION || !roomData) return;
    // Only auto-advance if everyone answered. Time-out no longer auto-skips immediately if we want host control, 
    // but typically we auto-advance on 0 for flow. 
    if (timeLeft <= 0 || (answeredCount > 0 && answeredCount === totalPlayers)) {
      const delay = 1800;
      const timeout = setTimeout(() => {
        nextQuestion(roomId, qIndex + 1, questions.length);
      }, delay);
      return () => clearTimeout(timeout);
    }
  }, [viewState, timeLeft, answeredCount, isHost, roomId, qIndex, questions.length, totalPlayers]);

  useEffect(() => {
    if (viewState === ViewState.GAME_OVER) {
      confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 }, colors: ['#3b82f6', '#06b6d4', '#ffffff'] });
    }
  }, [viewState]);

  const showError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(null), 3000);
  }, []);

  const onCreateRoom = async (source: string, subTopicId: string, customUrl: string, count: number, duration: number) => {
    if (!nickname.trim() || !user) return showError("Nickname required!");
    localStorage.setItem('duel_nickname', nickname);
    localStorage.setItem('duel_avatar', avatar);
    setViewState(ViewState.LOADING);
    try {
      const selectedSource = QUIZ_SOURCES[source as keyof typeof QUIZ_SOURCES];
      // Fix: Cast subtopics to any to allow dynamic indexing and avoid type inference errors on line 186
      const url = source === 'custom' ? customUrl : (selectedSource.subtopics as any)[subTopicId].url;
      const data = await fetchQuizData(url);
      let qList: Question[] = Array.isArray(data) ? data : (typeof data === 'object' ? Object.values(data).flat() as Question[] : []);
      const gameQs = qList.sort(() => 0.5 - Math.random()).slice(0, Math.min(count, 50));
      // Fix: Cast subtopics to any to allow dynamic indexing and avoid type inference errors on line 190
      const subtopicLabel = source === 'custom' ? 'Custom' : (selectedSource.subtopics as any)[subTopicId].label;
      const newRoomId = await createRoom(user.uid, nickname, avatar, gameQs, duration, selectedSource.label, subtopicLabel);
      setRoomId(newRoomId);
      startSubscription(newRoomId);
    } catch (e: any) { showError(e.message); setViewState(ViewState.LOBBY); }
  };

  const onJoinRoom = async (id: string) => {
    if (!nickname.trim() || !user || !id.trim()) return showError("Missing Code or Nickname");
    localStorage.setItem('duel_nickname', nickname);
    localStorage.setItem('duel_avatar', avatar);
    setViewState(ViewState.LOADING);
    try {
      const uId = id.toUpperCase().trim();
      await joinRoom(uId, user.uid, nickname, avatar);
      setRoomId(uId);
      startSubscription(uId);
    } catch (e: any) { showError(e.message); setViewState(ViewState.LOBBY); }
  };

  const startSubscription = (id: string) => {
    subscribeToRoom(id, (data) => {
      if (!data) { setRoomData(null); setViewState(ViewState.LOBBY); return; }
      setRoomData(data);
    });
  };

  const onLeave = useCallback(() => {
    if (roomData?.hostId === user?.uid && roomId) deleteRoom(roomId);
    setRoomData(null); setRoomId(''); setQuestions([]); setIncorrectAnswers([]); setSelectedOption(null); setViewState(ViewState.LOBBY);
  }, [roomData, user, roomId]);

  const handleOptionClick = (opt: string) => {
    if (!user || !roomData || roomData.answers?.[user.uid] !== undefined || selectedOption || !currentQ) return;
    setSelectedOption(opt);
    const isCorrect = opt == currentQ.answer.toString();
    playSound(isCorrect ? 'correct' : 'wrong');
    const score = isCorrect ? Math.ceil(100 + (timeLeft * 3)) : 0;
    submitAnswer(roomId, user.uid, qIndex, isCorrect, score);
    if (!isCorrect) setIncorrectAnswers(prev => [...prev, { ...currentQ, yourAnswer: opt }]);
  };

  const handleSkipQuestion = () => {
    if (isHost && roomId) nextQuestion(roomId, qIndex + 1, questions.length);
  };

  // --- Views ---

  if (viewState === ViewState.LOADING || (viewState === ViewState.GAME_QUESTION && questions.length === 0)) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-slate-950 text-white gap-4">
        <div className="animate-spin text-4xl text-blue-500"><i className="fas fa-circle-notch"></i></div>
        <p className="text-slate-500 font-mono text-xs uppercase tracking-widest">Synchronizing Game Data...</p>
      </div>
    );
  }

  if (viewState === ViewState.LOBBY) {
    return (
      <div className="min-h-full flex flex-col items-center justify-center p-6 bg-slate-950 overflow-y-auto">
        <div className="max-w-md w-full space-y-8 animate-pop">
          <div className="text-center">
            <h1 className="text-5xl font-black bg-clip-text text-transparent bg-gradient-to-br from-cyan-400 to-blue-600 mb-2 filter drop-shadow-[0_0_15px_rgba(59,130,246,0.5)]">
              DUEL<span className="text-white">LEARN</span>
            </h1>
            <p className="text-slate-500 font-mono tracking-widest text-xs uppercase">The Ultra Knowledge Battle</p>
          </div>
          <GlassCard>
            <div className="space-y-4">
               <div>
                 <label className="text-xs text-slate-400 uppercase font-bold ml-1 mb-1 block">Identity</label>
                 <div className="flex gap-2">
                   <div className="text-4xl bg-slate-900 rounded-xl flex items-center justify-center w-16 border border-white/5">{avatar}</div>
                   <input type="text" value={nickname} onChange={e => setNickname(e.target.value)} placeholder="Enter Nickname" className="flex-1 bg-slate-900 border border-white/10 rounded-xl px-4 text-white focus:outline-none focus:border-blue-500 font-bold tracking-wide" maxLength={12} />
                 </div>
               </div>
               <div className="pt-2">
                 <label className="text-xs text-slate-400 uppercase font-bold ml-1 mb-2 block">Choose Avatar</label>
                 <AvatarSelector selected={avatar} onSelect={setAvatar} />
               </div>
               <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/5">
                 <button onClick={() => setViewState('CREATE_SETUP' as any)} className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl shadow-lg transition-transform active:scale-95">Create</button>
                 <button onClick={() => setViewState('JOIN_INPUT' as any)} className="bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl shadow-lg transition-transform active:scale-95">Join</button>
               </div>
            </div>
          </GlassCard>
        </div>
        {errorMsg && <div className="fixed top-10 bg-red-600 text-white px-6 py-3 rounded-full font-bold shadow-2xl animate-slide-in z-50">{errorMsg}</div>}
      </div>
    );
  }

  if ((viewState as any) === 'CREATE_SETUP') {
    const subtopicOptions = QUIZ_SOURCES[setupSubject as keyof typeof QUIZ_SOURCES]?.subtopics || {};
    return (
      <div className="min-h-full flex items-center justify-center p-4 bg-slate-950">
        <GlassCard className="max-w-md w-full animate-slide-in">
           <h2 className="text-2xl font-bold mb-6 text-white flex items-center gap-3"><i className="fas fa-plus-circle text-blue-500"></i> Room Setup</h2>
           <form onSubmit={(e) => {
             e.preventDefault();
             const formData = new FormData(e.target as HTMLFormElement);
             onCreateRoom(formData.get('source') as string, formData.get('subtopic') as string, formData.get('customUrl') as string, Number(formData.get('count')), Number(formData.get('duration')));
           }} className="space-y-4">
             <div className="space-y-1">
               <label className="text-xs text-slate-400 block mb-1">Subject</label>
               <select 
                 name="source" 
                 value={setupSubject}
                 onChange={(e) => {
                   setSetupSubject(e.target.value);
                   const firstSub = Object.keys(QUIZ_SOURCES[e.target.value as keyof typeof QUIZ_SOURCES].subtopics)[0];
                   setSetupSubtopic(firstSub);
                 }}
                 className="w-full bg-slate-900 border border-white/10 rounded-xl p-3 text-white outline-none"
               >
                 {Object.entries(QUIZ_SOURCES).map(([id, info]) => <option key={id} value={id}>{info.label}</option>)}
               </select>
             </div>
             {setupSubject !== 'custom' && (
               <div className="space-y-1">
                 <label className="text-xs text-slate-400 block mb-1">Subtopic</label>
                 <select 
                   name="subtopic" 
                   value={setupSubtopic}
                   onChange={(e) => setSetupSubtopic(e.target.value)}
                   className="w-full bg-slate-900 border border-white/10 rounded-xl p-3 text-white outline-none"
                 >
                   {Object.entries(subtopicOptions).map(([id, info]: [string, any]) => <option key={id} value={id}>{info.label}</option>)}
                 </select>
               </div>
             )}
             {setupSubject === 'custom' && (
               <div className="space-y-1">
                 <label className="text-xs text-slate-400 block mb-1">JSON URL</label>
                 <input name="customUrl" type="url" placeholder="https://..." className="w-full bg-slate-900 rounded-xl p-3 text-white border border-white/10 outline-none" required />
               </div>
             )}
             <div className="grid grid-cols-2 gap-4">
               <div>
                  <label className="text-xs text-slate-400 block mb-1">Questions</label>
                  <input name="count" type="number" defaultValue={10} min={1} max={50} className="w-full bg-slate-900 rounded-xl p-3 text-white border border-white/10 outline-none" />
               </div>
               <div>
                  <label className="text-xs text-slate-400 block mb-1">Duration (s)</label>
                  <input name="duration" type="number" defaultValue={15} min={5} max={60} className="w-full bg-slate-900 rounded-xl p-3 text-white border border-white/10 outline-none" />
               </div>
             </div>
             <div className="flex gap-3 pt-4">
               <NeonButton variant="secondary" onClick={() => setViewState(ViewState.LOBBY)} type="button">Back</NeonButton>
               <NeonButton type="submit">Go Live</NeonButton>
             </div>
           </form>
        </GlassCard>
      </div>
    )
  }

  if ((viewState as any) === 'JOIN_INPUT') {
     return (
       <div className="min-h-full flex flex-col items-center justify-center p-4 bg-slate-950 overflow-y-auto">
         <div className="max-w-sm w-full space-y-4 animate-slide-in">
           <GlassCard>
             <h2 className="text-xl font-bold mb-4 text-white">Your Identity</h2>
             <div className="flex gap-2 mb-4">
                <div className="text-4xl bg-slate-900 rounded-xl flex items-center justify-center w-16 border border-white/10">{avatar}</div>
                <input type="text" value={nickname} onChange={e => setNickname(e.target.value)} className="flex-1 bg-slate-900 border border-white/10 rounded-xl px-4 text-white focus:outline-none focus:border-blue-500 font-bold" placeholder="Nickname" />
             </div>
             <AvatarSelector selected={avatar} onSelect={setAvatar} />
           </GlassCard>
           <GlassCard>
             <h2 className="text-xl font-bold mb-4 text-white">Join Code</h2>
             <input id="join-code" placeholder="CODE" className="w-full bg-slate-900 text-center text-3xl font-mono tracking-widest p-4 rounded-xl text-white uppercase mb-6 border-2 border-dashed border-slate-700 focus:border-blue-500 outline-none" autoFocus />
             <div className="flex gap-3">
               <NeonButton variant="secondary" onClick={() => setViewState(ViewState.LOBBY)}>Cancel</NeonButton>
               <NeonButton onClick={() => onJoinRoom((document.getElementById('join-code') as HTMLInputElement).value)}>Join</NeonButton>
             </div>
           </GlassCard>
         </div>
       </div>
     )
  }

  if (viewState === ViewState.WAITING_ROOM && roomData && user) {
    const players = Object.values(roomData.players) as Player[];
    const me = roomData.players[user.uid];
    const allReady = players.length > 0 && players.every(p => p.isReady);
    return (
      <div className="h-full flex flex-col bg-slate-950 p-4">
        <div className="flex justify-between items-center mb-6">
           <button onClick={onLeave} className="text-slate-500 hover:text-white transition-colors"><i className="fas fa-chevron-left"></i> Leave</button>
           <div className="bg-slate-900 px-4 py-1 rounded-full border border-white/5 text-cyan-400 font-mono font-bold tracking-widest flex items-center gap-2">
             <i className="fas fa-hashtag text-[10px]"></i> {roomId}
           </div>
        </div>
        <div className="mb-4">
           <h3 className="text-sm text-slate-400 font-mono uppercase">{roomData.subject} • {roomData.subtopic}</h3>
        </div>
        <div className="flex-1 grid grid-cols-2 gap-4 content-start overflow-y-auto hide-scrollbar">
          {players.map(p => (
            <div key={p.id} className={`relative p-4 rounded-2xl border transition-all animate-pop ${p.isReady ? 'bg-emerald-900/10 border-emerald-500/30 shadow-[0_0_10px_rgba(16,185,129,0.1)]' : 'bg-slate-900 border-white/5'}`}>
               <div className="text-4xl mb-2 text-center">{p.avatar}</div>
               <div className="text-center font-bold text-sm truncate text-slate-200">{p.name}</div>
               {p.isReady && <div className="absolute top-2 right-2 text-emerald-500 text-xs animate-pulse"><i className="fas fa-check-circle"></i> READY</div>}
               {isHost && p.id !== user.uid && (
                 <button 
                   onClick={() => removePlayer(roomId, p.id)} 
                   className="absolute -top-1 -right-1 w-6 h-6 bg-red-600 rounded-full text-[10px] flex items-center justify-center border-2 border-slate-950 text-white shadow-lg active:scale-90"
                 >
                   <i className="fas fa-times"></i>
                 </button>
               )}
            </div>
          ))}
        </div>
        <div className="mt-auto pt-6 bg-slate-950">
          <div className="text-center mb-4 text-slate-500 text-xs animate-pulse font-mono">{allReady ? "ALL PLAYERS READY!" : "WAITING FOR CHALLENGERS..."}</div>
          {isHost ? (
             <NeonButton variant={allReady ? 'success' : 'secondary'} disabled={!allReady} onClick={() => startGame(roomId)}>{allReady ? "LAUNCH BATTLE" : "STILL WAITING..."}</NeonButton>
          ) : (
            <NeonButton variant={me?.isReady ? 'danger' : 'primary'} onClick={() => toggleReady(roomId, user.uid, !me?.isReady)}>{me?.isReady ? "CANCEL READY" : "LOCK IN!"}</NeonButton>
          )}
        </div>
      </div>
    );
  }

  if (viewState === ViewState.GAME_QUESTION && roomData && user && currentQ) {
    const progress = (timeLeft / roomData.questionDuration) * 100;
    const progressColor = timeLeft < 5 ? 'bg-red-500' : 'bg-blue-500';
    const hasAnswered = roomData.answers?.[user.uid] !== undefined;
    return (
      <div className="h-full flex flex-col bg-slate-950 overflow-hidden">
        <div className="h-1 w-full bg-slate-900">
          <div className={`h-full ${progressColor} transition-all duration-300 ease-linear`} style={{ width: `${progress}%` }} />
        </div>
        <div className="flex justify-between items-center p-4 text-xs font-bold text-slate-500">
           <div className="bg-slate-900 px-3 py-1 rounded-full border border-white/5">Q{qIndex + 1} / {questions.length}</div>
           <div className="text-blue-400">SCORE: {roomData.players[user.uid]?.score || 0}</div>
           <div className="bg-slate-900 px-3 py-1 rounded-full border border-white/5 flex items-center gap-2"><i className="fas fa-users"></i> {answeredCount}/{totalPlayers}</div>
        </div>
        <div className="flex-1 flex flex-col justify-center px-6 animate-slide-in">
           <div className="max-h-[30vh] overflow-y-auto hide-scrollbar mb-6">
             <h2 className="text-xl md:text-3xl font-bold text-white text-center leading-relaxed">{currentQ.question}</h2>
           </div>
           <div className="grid grid-cols-1 gap-3 pb-8">
             {currentQ.options.map((opt, idx) => {
               let btnClass = "bg-slate-900/50 border-white/5 hover:bg-slate-800 text-slate-300";
               if (selectedOption === opt) btnClass = "bg-blue-600 border-blue-400 text-white shadow-lg scale-[1.02]";
               else if (selectedOption && selectedOption !== opt) btnClass = "opacity-30";
               return (
                 <button key={idx} disabled={!!selectedOption || hasAnswered} onClick={() => handleOptionClick(opt)} className={`relative w-full p-4 rounded-xl border text-left text-base md:text-lg font-semibold transition-all duration-150 ${btnClass}`}>
                   <div className="flex items-center">
                     <span className="w-8 h-8 rounded-full bg-black/30 flex items-center justify-center mr-3 text-xs font-mono text-slate-400 border border-white/5">{String.fromCharCode(65 + idx)}</span>
                     <span className="flex-1">{opt}</span>
                   </div>
                 </button>
               )
             })}
           </div>
           {isHost && !hasAnswered && (
             <div className="mt-4 flex justify-center">
               <button onClick={handleSkipQuestion} className="text-xs text-slate-600 hover:text-red-500 font-mono uppercase tracking-widest border border-slate-800 px-4 py-2 rounded-lg transition-colors">
                 Force Skip Round
               </button>
             </div>
           )}
        </div>
        <div className="h-16 bg-slate-900/40 border-t border-white/5 flex items-center px-4 overflow-x-auto hide-scrollbar gap-6">
           {(Object.values(roomData.players) as Player[]).sort((a,b) => b.score - a.score).map((p, i) => (
             <div key={p.id} className={`flex items-center gap-2 min-w-max transition-all ${p.id === user.uid ? 'opacity-100' : 'opacity-40'}`}>
                <div className="text-xl">{p.avatar}</div>
                <div>
                  <div className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Rank #{i+1}</div>
                  <div className="text-[10px] font-bold text-slate-300 truncate w-14">{p.name}</div>
                </div>
                <div className="text-[10px] font-mono text-blue-400 bg-blue-500/10 px-1.5 rounded">{p.score}</div>
             </div>
           ))}
        </div>
      </div>
    );
  }

  if (viewState === ViewState.GAME_OVER && roomData) {
    const players = (Object.values(roomData.players) as Player[]).sort((a,b) => b.score - a.score);
    const winner = players[0];
    return (
      <div className="min-h-full flex flex-col bg-slate-950 p-6 animate-pop">
         <div className="text-center mt-6 mb-8">
           <div className="text-6xl mb-2 animate-bounce">🏆</div>
           <h2 className="text-3xl font-black text-white bg-clip-text text-transparent bg-gradient-to-r from-yellow-400 to-amber-600">{winner?.name} WINS!</h2>
           <p className="text-slate-500 font-mono text-xs uppercase tracking-widest mt-1">Battle Champion</p>
         </div>
         <div className="flex-1 space-y-2.5 overflow-y-auto pb-4 hide-scrollbar">
           {players.map((p, i) => (
             <div key={p.id} className={`flex items-center p-3 rounded-xl border transition-all ${i===0 ? 'bg-yellow-500/10 border-yellow-500/30 shadow-lg' : 'bg-slate-900/50 border-white/5'}`}>
                <div className={`font-black text-lg w-8 text-center ${i===0 ? 'text-yellow-400' : 'text-slate-600'}`}>{i+1}</div>
                <div className="text-3xl mr-3">{p.avatar}</div>
                <div className="flex-1 font-bold text-slate-200 truncate">{p.name}</div>
                <div className="font-mono text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded text-sm">{p.score}</div>
             </div>
           ))}
         </div>
         <div className="mt-auto space-y-3 pt-4">
           {incorrectAnswers.length > 0 && <NeonButton variant="secondary" onClick={() => generatePDF(incorrectAnswers)}><i className="fas fa-file-pdf mr-2 text-red-500"></i> Review Mistakes</NeonButton>}
           <NeonButton onClick={onLeave}>Return Home</NeonButton>
         </div>
      </div>
    );
  }
  return null;
};

export default App;