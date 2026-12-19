// One place to import the view library from.
import { h, render, Fragment, createContext } from '../vendor/preact.mjs';
import { useState, useEffect, useMemo, useRef, useCallback, useReducer, useContext, useLayoutEffect } from '../vendor/hooks.mjs';
import htm from '../vendor/htm.mjs';

export const html = htm.bind(h);
export { h, render, Fragment, createContext, useState, useEffect, useMemo, useRef, useCallback, useReducer, useContext, useLayoutEffect };
