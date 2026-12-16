import { createSlice } from '@reduxjs/toolkit'

const initialState = {
  sidebarOpen: true,
  chatOpen: false,
  // The dataset currently on screen: drives the theme, the "Ask Data" button and the sidebar link.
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
    clearDataset: (state) => {
      state.datasetId = null
      state.domain = null
      state.chatOpen = false
    },
  },
})

export const { toggleSidebar, toggleChat, setChatOpen, setDataset, clearDataset } = uiSlice.actions

export default uiSlice.reducer
