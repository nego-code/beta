import React, { useState, useEffect, useRef } from 'react';
import { 
  Clock, Users, Gavel, CheckCircle, Trophy, ArrowDownRight, History, Play, 
  UserCircle, Settings, Trash2, Key, List, Plus, Edit, FileText, X, AlertTriangle, Volume2, VolumeX, Printer, Calendar, ChevronRight
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, onSnapshot, addDoc, deleteDoc, updateDoc } from 'firebase/firestore';

// --- INICJALIZACJA FIREBASE ---
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

const generateInviteCode = () => Math.random().toString(36).substring(2, 8).toUpperCase();

// --- POMOCNIK DŹWIĘKOWY (Web Audio API) ---
const playSound = (type) => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    
    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    
    if (type === 'ding') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.1);
      gainNode.gain.setValueAtTime(0.5, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    } else if (type === 'tick') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(400, ctx.currentTime);
      gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    }
  } catch (e) {
    console.log("Audio not supported or user hasn't interacted yet");
  }
};

export default function App() {
  const [user, setUser] = useState(null);
  
  // Nawigacja
  const [role, setRole] = useState(null); 
  const [currentView, setCurrentView] = useState('selectRole'); 
  
  // Dane globalne (z chmury)
  const [allAuctions, setAllAuctions] = useState([]);
  const [allBids, setAllBids] = useState([]);
  const [allInvites, setAllInvites] = useState([]);

  // Stan dla Organizatora
  const [activeAuctionId, setActiveAuctionId] = useState(null);
  const [editingAuction, setEditingAuction] = useState(null);
  const [newSellerName, setNewSellerName] = useState('');

  // Stan dla Sprzedawcy
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [sellerProfile, setSellerProfile] = useState(null); 
  const [termsAccepted, setTermsAccepted] = useState(false); 

  // Stan logowania organizatora (Demo)
  const [orgPasswordInput, setOrgPasswordInput] = useState('');

  // Stan licytacji w pokoju
  const [timeLeft, setTimeLeft] = useState(0);
  const [timeToStart, setTimeToStart] = useState(0); 
  const [bidPrice, setBidPrice] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true); 

  const prevBidsCountRef = useRef(0);
  const lastTickRef = useRef(0);

  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (error) {
        console.error("Błąd logowania:", error);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;

    let unsubAuctions, unsubBids, unsubInvites;

    try {
      unsubAuctions = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'auctions'), 
        (snap) => {
          setAllAuctions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }
      );
      
      unsubBids = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'bids'), 
        (snap) => {
          setAllBids(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }
      );
      
      unsubInvites = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'invites'), 
        (snap) => {
          setAllInvites(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }
      );
    } catch (error) {
      console.error("Błąd inicjalizacji nasłuchiwania Firestore:", error);
    }

    return () => { 
      if (unsubAuctions) unsubAuctions(); 
      if (unsubBids) unsubBids(); 
      if (unsubInvites) unsubInvites(); 
    };
  }, [user]);

  const myAuctions = allAuctions.filter(a => a.organizerId === user?.uid);
  const currentAuction = allAuctions.find(a => a.id === activeAuctionId);
  const currentBids = allBids.filter(b => b.auctionId === activeAuctionId).sort((a, b) => a.amount - b.amount);
  const currentInvites = allInvites.filter(i => i.auctionId === activeAuctionId);

  useEffect(() => {
    if (currentView === 'room' && soundEnabled && currentBids.length > prevBidsCountRef.current && prevBidsCountRef.current !== 0) {
      playSound('ding');
    }
    prevBidsCountRef.current = currentBids.length;
  }, [currentBids.length, currentView, soundEnabled]);

  useEffect(() => {
    let interval;
    if (currentView === 'room' && currentAuction?.status === 'active' && currentAuction?.endTime) {
      interval = setInterval(() => {
        const remaining = Math.max(0, Math.floor((currentAuction.endTime - Date.now()) / 1000));
        setTimeLeft(remaining);

        if (remaining <= 10 && remaining > 0 && soundEnabled && remaining !== lastTickRef.current) {
          playSound('tick');
          lastTickRef.current = remaining;
        }

        if (remaining === 0 && role === 'organizer') {
          handleEndAuction(currentAuction.id);
        }
      }, 200);
    }
    return () => clearInterval(interval);
  }, [currentView, currentAuction?.status, currentAuction?.endTime, role, soundEnabled]);

  const handleEndAuction = async (auctionId) => {
    try {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'auctions', auctionId), { status: 'finished' });
    } catch (error) {
      console.error("Błąd przy kończeniu aukcji:", error);
    }
  };

  if (!user) {
    return <div>Łączenie z chmurą...</div>;
  }

  return (
    <div className="min-h-screen p-8 bg-slate-900 text-white">
      <h1 className="text-3xl font-bold mb-4">Platforma Przetargowa</h1>
      <p>Zaimportowano komponent aplikacji z logiką Firebase i widokami aukcji.</p>
      <p className="mt-3 text-slate-300">Aktualny widok: {currentView}</p>
      <p className="text-slate-300">Liczba aukcji: {myAuctions.length}</p>
      <button
        className="mt-6 px-4 py-2 bg-blue-600 rounded"
        onClick={() => setCurrentView('room')}
      >
        Przejdź do pokoju
      </button>
      {currentView === 'room' && (
        <div className="mt-6 p-4 border border-slate-700 rounded">
          <p>Oferty: {currentBids.length}</p>
          <p>Zaproszenia: {currentInvites.length}</p>
          <p>Pozostały czas: {timeLeft}s</p>
        </div>
      )}
    </div>
  );
}
