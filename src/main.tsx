import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/fraunces/wght.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/outfit';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
