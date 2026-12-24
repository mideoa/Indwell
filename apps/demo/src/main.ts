import './style.css';
import { mount } from './app';
import { Store } from './store';

mount(document.body, new Store());
