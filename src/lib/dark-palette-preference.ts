// M2: the dark palette is a browser display preference only (Final_Theme_UI). It is kept out of AppContext so that
// the demo-persona context never touches browser storage (see demo-persona-isolation.test.ts). It holds no identity,
// role, permission or persona data.
export type DarkPalettePreference = 'default' | 'gold';

const STORAGE_KEY = 'dark-palette';

export function readDarkPalettePreference(): DarkPalettePreference {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'gold' ? 'gold' : 'default';
  } catch (error) {
    console.warn('Unable to read the dark palette preference.', error);
    return 'default';
  }
}

export function saveDarkPalettePreference(palette: DarkPalettePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, palette);
  } catch (error) {
    console.warn('Unable to save the dark palette preference.', error);
  }
}
