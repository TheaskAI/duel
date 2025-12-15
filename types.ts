export interface Question {
  question: string;
  options: string[];
  answer: string | number;
  explanation?: string;
  subtopic?: string;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  score: number;
  isReady: boolean;
  lastAnswerTime?: number;
}

export type RoomStatus = 'waiting' | 'starting' | 'playing' | 'finished';

export interface RoomData {
  hostId: string;
  status: RoomStatus;
  questionDuration: number;
  currentQuestionIndex: number;
  players: Record<string, Player>;
  answers: Record<string, boolean>; 
  questionStartTime: number | null; 
  subject?: string;
  subtopic?: string;
}

export interface IncorrectAnswer extends Question {
  yourAnswer: string;
}

export enum ViewState {
  LOADING = 'LOADING',
  LOBBY = 'LOBBY',
  WAITING_ROOM = 'WAITING_ROOM',
  COUNTDOWN = 'COUNTDOWN',
  GAME_QUESTION = 'GAME_QUESTION',
  GAME_LEADERBOARD = 'GAME_LEADERBOARD',
  GAME_OVER = 'GAME_OVER'
}