import { useState, useEffect } from 'react';
import Home from './pages/Home';
import Room from './pages/Room';
import Admin from './pages/Admin';
import { getToken, setToken, clearToken } from './lib/token';

export default function App() {
  const [route, setRoute] = useState(() => window.location.hash.slice(1) || '/');

  useEffect(() => {
    const onHash = () => setRoute(window.location.hash.slice(1) || '/');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (to: string) => {
    window.location.hash = to;
    setRoute(to);
  };

  // 路由
  if (route.startsWith('/room/')) {
    const code = route.split('/room/')[1].split('/')[0];
    return <Room roomCode={code} navigate={navigate} />;
  }
  if (route === '/admin') {
    return <Admin navigate={navigate} />;
  }
  return <Home navigate={navigate} />;
}
