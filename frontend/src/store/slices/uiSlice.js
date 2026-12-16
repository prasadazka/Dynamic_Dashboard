import { createSlice } from '@reduxjs/toolkit'

// Below the md breakpoint the sidebar is an overlay, so it starts closed there.
const wideScreen = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 768px)').matches

const initialState = {
  sidebarOpen: wideScreen(),
  chatOpen: false,
  // The last dataset opened: drives the theme, the "Ask Data" button and the sidebar "Dashboard" link.
  datasetId: null,
  domain: null,
}

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    toggleSidebar: (state) => {
      state.sidebarOpen = !state.sidebarOpen
    },
    setSidebarOpen: (state, action) => {
      state.sidebarOpen = action.payload
    },
    toggleChat: (state) => {
      state.chatOpen = !state.chatOpen
    },
    setChatOpen: (state, action) => {
      state.chatOpen = action.payload
    },
    setDataset: (state, action) => {
      state.datasetId = action.payload.id
      state.domain = action.payload.domain
    },
  },
})

export const { toggleSidebar, setSidebarOpen, toggleChat, setChatOpen, setDataset } = uiSlice.actions

export default uiSlice.reducer
