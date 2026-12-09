import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import { hideSplash } from './splash'

createApp(App).mount('#app')
hideSplash()
