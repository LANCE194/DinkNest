import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './shared/theme/index.css';
import { initMotion } from './shared/lib/motion';
initMotion(); // subtle reveal, ripple, tilt and magnetic effects (off when reduced motion is on)
createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
