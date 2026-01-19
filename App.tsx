import React, { useState } from 'react';
import { GameState } from './types';
import { GameEngine } from './components/GameEngine';
import { Play, RotateCcw, Trophy, Zap, Bomb } from 'lucide-react';

export default function App() {
  const [gameState, setGameState] = useState<GameState>(GameState.MENU);
  const [lastScore, setLastScore] = useState(0);
  const [highScore, setHighScore] = useState(0);

  const startGame = () => {
    setGameState(GameState.PLAYING);
  };

  const handleGameOver = (score: number) => {
      setLastScore(score);
      if (score > highScore) setHighScore(score);
      setGameState(GameState.GAME_OVER);
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 bg-[#050505] relative overflow-hidden font-sans select-none">
        
        {/* Dynamic Background */}
        <div className="fixed inset-0 z-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-slate-900 via-black to-black"></div>
        <div className="fixed inset-0 z-0 opacity-30 pointer-events-none" 
             style={{ 
                 backgroundImage: 'radial-gradient(#4f4f4f 1px, transparent 1px)', 
                 backgroundSize: '40px 40px' 
             }}>
        </div>
        
        {/* Vignette */}
        <div className="fixed inset-0 z-0 pointer-events-none bg-[radial-gradient(transparent_0%,#000_90%)]"></div>

        {/* Header */}
        <header className="absolute top-6 left-6 z-40 flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center rounded-lg shadow-[0_0_15px_rgba(6,182,212,0.5)]">
                <Zap className="text-white fill-white" size={20} />
            </div>
            <div>
                <h1 className="text-2xl font-black text-white tracking-wider italic font-cyber">
                    NEON<span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-purple-500">BLADE</span>
                </h1>
            </div>
        </header>

        {/* Menu State */}
        {gameState === GameState.MENU && (
            <div className="relative z-10 text-center animate-in fade-in zoom-in duration-500 flex flex-col items-center">
                <div className="mb-8 relative inline-block group">
                    <div className="absolute inset-0 bg-cyan-500 blur-[80px] opacity-20 group-hover:opacity-40 transition-opacity"></div>
                    <h2 className="relative text-7xl md:text-9xl font-black text-white italic tracking-tighter drop-shadow-2xl font-cyber">
                        SLICE
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-500 via-pink-500 to-red-500">
                           &nbsp;X
                        </span>
                        <br/>
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-400">
                            DICE
                        </span>
                    </h2>
                </div>
                
                <div className="flex flex-col gap-2 mb-12 text-gray-300 bg-black/50 p-6 rounded-xl border border-white/10 backdrop-blur-sm max-w-md">
                    <p className="flex items-center gap-3 text-lg"><Zap size={20} className="text-cyan-400" /> Slice shapes for points</p>
                    <p className="flex items-center gap-3 text-lg"><Zap size={20} className="text-yellow-400" /> Chain hits for <b>COMBOS</b></p>
                    <p className="flex items-center gap-3 text-lg text-red-400 font-bold"><Bomb size={20} /> AVOID THE BOMBS!</p>
                </div>
                
                <button 
                    onClick={startGame}
                    className="group relative px-12 py-6 bg-white text-black font-black text-2xl uppercase tracking-widest overflow-hidden transition-all hover:scale-110 hover:shadow-[0_0_50px_rgba(6,182,212,0.5)] skew-x-[-10deg]"
                >
                    <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-cyan-500 to-blue-600 translate-x-[-100%] group-hover:translate-x-0 transition-transform duration-300 ease-in-out"></div>
                    <span className="relative z-10 flex items-center gap-3 group-hover:text-white transition-colors skew-x-[10deg]">
                        <Play className="w-8 h-8 fill-current" /> INITIATE LINK
                    </span>
                </button>
            </div>
        )}

        {/* Playing State */}
        {gameState === GameState.PLAYING && (
            <div className="w-full h-full absolute inset-0 z-10">
                 <GameEngine onGameOver={handleGameOver} />
            </div>
        )}

        {/* Game Over State */}
        {gameState === GameState.GAME_OVER && (
             <div className="z-20 max-w-md w-full bg-black/80 backdrop-blur-xl border-t-4 border-cyan-500 p-10 text-center shadow-2xl animate-in fade-in slide-in-from-bottom-10">
                 <Trophy className="w-20 h-20 text-yellow-400 mx-auto mb-6 drop-shadow-[0_0_20px_rgba(250,204,21,0.6)] animate-bounce" />
                 
                 <h2 className="text-5xl font-black text-white mb-2 italic font-cyber">TIME'S UP</h2>
                 <p className="text-gray-400 mb-8 font-mono">NEURAL LINK DISCONNECTED</p>
                 
                 <div className="grid grid-cols-2 gap-4 mb-8">
                     <div className="bg-white/5 p-6 rounded border border-white/10">
                         <div className="text-xs text-cyan-400 uppercase tracking-widest mb-1 font-bold">Score</div>
                         <div className="text-4xl text-white font-black font-mono">{lastScore}</div>
                     </div>
                     <div className="bg-white/5 p-6 rounded border border-white/10">
                         <div className="text-xs text-purple-400 uppercase tracking-widest mb-1 font-bold">Best</div>
                         <div className="text-4xl text-yellow-400 font-black font-mono">{highScore}</div>
                     </div>
                 </div>
                 
                 <button 
                     onClick={startGame}
                     className="w-full py-5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xl shadow-lg transition-all transform hover:scale-[1.02] flex items-center justify-center gap-2 uppercase tracking-wider font-cyber"
                 >
                     <RotateCcw size={24} /> Re-Calibrate
                 </button>
                 
                 <button 
                     onClick={() => setGameState(GameState.MENU)}
                     className="w-full mt-4 py-3 text-gray-500 hover:text-white font-bold text-sm transition-colors uppercase"
                 >
                     Abort Session
                 </button>
             </div>
        )}
    </div>
  );
}
