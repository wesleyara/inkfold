/**
 * The app's keyboard shortcuts in one place: `App.vue` binds them from here and the preferences
 * list them from here. Viewer and thumbnail keys are handled by those components; they are listed
 * so the panel is complete.
 */

export const SHORTCUTS = {
  newNotebook: 'Mod+N',
  openNotebook: 'Mod+O',
  save: 'Mod+S',
  saveAs: 'Mod+Shift+S',
  blankPage: 'Mod+Shift+N',
  preferences: 'Mod+,',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  redoAlt: 'Mod+Y',
  duplicate: 'Mod+D',
  layerForward: ']',
  layerBackward: '[',
  pageLayerAbove: 'Mod+PageUp',
  pageLayerBelow: 'Mod+PageDown',
  rotateRight: 'Mod+]',
  rotateLeft: 'Mod+[',
  pen: 'P',
  highlighter: 'H',
  eraser: 'E',
  eraserType: 'Shift+E',
  move: 'V',
  lasso: 'L',
  lassoShape: 'Shift+L',
  shape: 'S',
  text: 'T',
  crop: 'C',
  block: 'B',
  formula: 'F',
  copy: 'Mod+C',
  cut: 'Mod+X',
  paste: 'Mod+V',
  deleteSelection: 'Delete',
  deselect: 'Escape',
  search: 'Mod+F',
  searchNext: 'F3',
  searchPrevious: 'Shift+F3',
} as const

export interface ShortcutEntry {
  /** Translation key under `shortcuts`. */
  id: string
  keys: string[]
}

export interface ShortcutGroup {
  id: 'file' | 'edit' | 'tools' | 'view' | 'pages'
  items: ShortcutEntry[]
}

const entry = (id: string, ...keys: string[]): ShortcutEntry => ({ id, keys })
const S = SHORTCUTS

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'file',
    items: [
      entry('newNotebook', S.newNotebook),
      entry('openNotebook', S.openNotebook),
      entry('save', S.save),
      entry('saveAs', S.saveAs),
      entry('preferences', S.preferences),
    ],
  },
  {
    id: 'edit',
    items: [
      entry('undo', S.undo),
      entry('redo', S.redo, S.redoAlt),
      entry('copy', S.copy),
      entry('cut', S.cut),
      entry('paste', S.paste),
      entry('deleteSelection', S.deleteSelection),
      entry('deselect', S.deselect),
    ],
  },
  {
    id: 'tools',
    items: [
      entry('pen', S.pen),
      entry('highlighter', S.highlighter),
      entry('eraser', S.eraser),
      entry('eraserType', S.eraserType),
      entry('move', S.move),
      entry('lasso', S.lasso),
      entry('lassoShape', S.lassoShape),
      entry('shape', S.shape),
      entry('text', S.text),
      entry('crop', S.crop),
      entry('block', S.block),
      entry('formula', S.formula),
      entry('finishSpline', 'Enter'),
      entry('splineBack', 'Backspace'),
      entry('splineNudge', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'),
    ],
  },
  {
    id: 'view',
    items: [
      entry('zoomIn', 'Mod+='),
      entry('zoomOut', 'Mod+-'),
      entry('fitWidth', 'Mod+0'),
      entry('zoomWheel', 'Mod'),
      entry('panDrag', 'Space'),
      entry('search', S.search),
      entry('searchStep', S.searchNext, S.searchPrevious),
      entry('firstPage', 'Home'),
      entry('lastPage', 'End'),
      entry('previousPage', 'PageUp'),
      entry('nextPage', 'PageDown'),
    ],
  },
  {
    id: 'pages',
    items: [
      entry('blankPage', S.blankPage),
      entry('duplicate', S.duplicate),
      entry('layerForward', S.layerForward),
      entry('layerBackward', S.layerBackward),
      entry('pageLayerAbove', S.pageLayerAbove),
      entry('pageLayerBelow', S.pageLayerBelow),
      entry('rotateRight', S.rotateRight),
      entry('rotateLeft', S.rotateLeft),
      entry('moveUp', 'Alt+ArrowUp'),
      entry('moveDown', 'Alt+ArrowDown'),
      entry('deletePages', 'Delete'),
      entry('selectAll', 'Mod+A'),
    ],
  },
]
