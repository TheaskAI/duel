import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously, 
  User,
  onAuthStateChanged
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  onSnapshot, 
  runTransaction, 
  deleteDoc,
  serverTimestamp,
  Timestamp,
  increment,
  deleteField
} from 'firebase/firestore';
import { RoomData, Question } from '../types';

const firebaseConfig = {
  apiKey: "AIzaSyD4NR4i55WLy_BCRwxk-xkWPaNxFLtDfxE",
  authDomain: "quiz-app-live-9158e.firebaseapp.com",
  projectId: "quiz-app-live-9158e",
  storageBucket: "quiz-app-live-9158e.appspot.com",
  messagingSenderId: "130854500097",
  appId: "1:130854500097:web:3b683d1cda55e680d9cd00"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const APP_ID_PATH = 'quiz-app-live-9158e';
const ROOMS_COLLECTION = `artifacts/${APP_ID_PATH}/public/data/challengeRooms`;
const QUESTIONS_COLLECTION = `artifacts/${APP_ID_PATH}/public/data/challengeQuestions`;

export const getFirebaseUser = (): Promise<User> => {
  return new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      if (user) resolve(user);
      else signInAnonymously(auth).then((cred) => resolve(cred.user)).catch(reject);
    });
  });
};

export const createRoom = async (
  hostId: string, 
  nickname: string, 
  avatar: string, 
  questions: Question[], 
  duration: number,
  subject: string,
  subtopic: string
): Promise<string> => {
  const roomId = Math.random().toString(36).substring(2, 7).toUpperCase();
  
  await setDoc(doc(db, QUESTIONS_COLLECTION, roomId), { questions });
  
  const roomData: RoomData = {
    hostId,
    status: 'waiting',
    questionDuration: duration,
    currentQuestionIndex: -1,
    questionStartTime: null,
    answers: {},
    subject,
    subtopic,
    players: {
      [hostId]: {
        id: hostId,
        name: nickname,
        avatar,
        score: 0,
        isReady: true
      }
    }
  };

  await setDoc(doc(db, ROOMS_COLLECTION, roomId), roomData);
  return roomId;
};

export const joinRoom = async (roomId: string, userId: string, nickname: string, avatar: string): Promise<void> => {
  const roomRef = doc(db, ROOMS_COLLECTION, roomId);
  
  await runTransaction(db, async (t) => {
    const roomSnap = await t.get(roomRef);
    if (!roomSnap.exists()) throw new Error("Room not found");
    const data = roomSnap.data() as RoomData;
    
    if (data.status !== 'waiting') throw new Error("Game already started");
    
    t.update(roomRef, {
      [`players.${userId}`]: {
        id: userId,
        name: nickname,
        avatar,
        score: 0,
        isReady: false
      }
    });
  });
};

export const removePlayer = async (roomId: string, userId: string) => {
  const roomRef = doc(db, ROOMS_COLLECTION, roomId);
  await updateDoc(roomRef, {
    [`players.${userId}`]: deleteField()
  });
};

export const subscribeToRoom = (roomId: string, callback: (data: RoomData | null) => void) => {
  return onSnapshot(doc(db, ROOMS_COLLECTION, roomId), (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data();
      if (data.questionStartTime instanceof Timestamp) {
        data.questionStartTime = data.questionStartTime.toMillis();
      }
      callback(data as RoomData);
    } else {
      callback(null);
    }
  }, (error) => {
    console.error("Room subscription error:", error);
    callback(null);
  });
};

export const getRoomQuestions = async (roomId: string): Promise<Question[]> => {
  const snap = await getDoc(doc(db, QUESTIONS_COLLECTION, roomId));
  return snap.exists() ? snap.data().questions : [];
};

export const toggleReady = async (roomId: string, userId: string, isReady: boolean) => {
  await updateDoc(doc(db, ROOMS_COLLECTION, roomId), {
    [`players.${userId}.isReady`]: isReady
  });
};

export const startGame = async (roomId: string) => {
  await updateDoc(doc(db, ROOMS_COLLECTION, roomId), {
    status: 'playing',
    currentQuestionIndex: 0,
    answers: {},
    questionStartTime: serverTimestamp()
  });
};

export const submitAnswer = async (
  roomId: string, 
  userId: string, 
  questionIndex: number, 
  isCorrect: boolean, 
  scoreToAdd: number
) => {
  const roomRef = doc(db, ROOMS_COLLECTION, roomId);
  
  await runTransaction(db, async (t) => {
    const docSnap = await t.get(roomRef);
    if (!docSnap.exists()) return;
    const data = docSnap.data() as RoomData;

    if (data.currentQuestionIndex !== questionIndex) return;
    if (data.answers && data.answers[userId] !== undefined) return;

    t.update(roomRef, {
      [`players.${userId}.score`]: increment(scoreToAdd),
      [`answers.${userId}`]: isCorrect
    });
  });
};

export const nextQuestion = async (roomId: string, nextIndex: number, totalQuestions: number) => {
  const roomRef = doc(db, ROOMS_COLLECTION, roomId);
  if (nextIndex >= totalQuestions) {
    await updateDoc(roomRef, { status: 'finished' });
  } else {
    await updateDoc(roomRef, {
      currentQuestionIndex: nextIndex,
      answers: {},
      questionStartTime: serverTimestamp()
    });
  }
};

export const deleteRoom = async (roomId: string) => {
  try {
    await deleteDoc(doc(db, ROOMS_COLLECTION, roomId));
    await deleteDoc(doc(db, QUESTIONS_COLLECTION, roomId));
  } catch (e) {
    console.log("Cleanup error", e);
  }
};