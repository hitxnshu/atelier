import { create } from 'zustand';

/** Focus mode: true while the user is typing. The page chrome fades until the mouse moves. */
export const useFocusMode = create<{ focused: boolean }>(() => ({ focused: false }));
export const setFocused = (focused: boolean) => {
  if (useFocusMode.getState().focused !== focused) useFocusMode.setState({ focused });
};

/** Classes for chrome that should fade in focus mode. Keyboard focus inside brings it back. */
export const fadeInFocus = (focused: boolean) =>
  `transition-opacity duration-500 focus-within:opacity-100 ${focused ? 'opacity-0' : 'opacity-100'}`;
