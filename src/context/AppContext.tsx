'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
    DEFAULT_PREFS,
    PREFS_COOKIE,
    conditionParamFor,
    parsePrefs,
    sellerLocationsFor,
    writePrefsCookie,
    type ConditionFilter,
    type DigitalFilter,
    type FormatFilter,
    type Prefs,
} from '@/lib/prefs';
import { readCookie } from '@/lib/consent';
import type { RegionCode } from '@/lib/chile-regions';

export type { ConditionFilter, DigitalFilter, FormatFilter };

const CONDITION_STORAGE_KEY = 'pio_condition';
const INTERNATIONAL_STORAGE_KEY = 'pio_international';
const NATIONAL_STORAGE_KEY = 'pio_national';
const DIGITAL_STORES_STORAGE_KEY = 'pio_digital_stores';
const REGION_STORAGE_KEY = 'pio_region';
const FORMAT_STORAGE_KEY = 'pio_format';
const DIGITAL_STORAGE_KEY = 'pio_digital';
const SAVED_GAMES_STORAGE_KEY = 'pio_saved_games';

export interface SavedGame {
    id: number;
    savedAt: string;
}

interface AppState {
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    condition: ConditionFilter;
    setCondition: (c: ConditionFilter) => void;
    /** Filtro global de formato: físico ↔ digital. Vive en la barra; la
     *  condición (nuevo/usado) quedó en el menú de preferencias porque solo
     *  tiene sentido dentro de lo físico. */
    format: FormatFilter;
    setFormat: (f: FormatFilter) => void;
    digital: DigitalFilter;
    setDigital: (f: DigitalFilter) => void;
    /** El `?condition=` que le toca a la API, derivado del PAR (formato,
     *  condición). Vive aquí por el mismo motivo que `sellerLocationsParam`: la
     *  tabla de esa traducción tiene que estar en un solo sitio. */
    conditionParam: string | undefined;
    /** Filtro global de procedencia. Al apagarlo, las ofertas de tiendas
     *  internacionales dejan de contar en toda la plataforma. */
    includeInternational: boolean;
    setIncludeInternational: (v: boolean) => void;
    /** Filtro global de tiendas «nacionales» (las que operan en varias regiones). */
    includeNational: boolean;
    setIncludeNational: (v: boolean) => void;
    /** Filtro global de tiendas digitales (sin tienda física: Steam, eShop…).
     *  No es el formato digital de la oferta: eso es `digital`. */
    includeDigitalStores: boolean;
    setIncludeDigitalStores: (v: boolean) => void;
    /** Región elegida en el mapa del header; `null` = todas. Con una región,
     *  solo se ven las tiendas físicas de esa región. */
    region: RegionCode | null;
    setRegion: (r: RegionCode | null) => void;
    /** El valor de `?seller_locations=` que le toca a la API, o undefined cuando
     *  no hay que acotar nada. Vive aquí para que los consumidores no repitan la
     *  traducción de los cuatro controles de ubicación. */
    sellerLocationsParam: string | undefined;
    /** `false` durante el primer render, hasta que se leen las preferencias
     *  guardadas. Quien pinte contenido que dependa de los filtros debe
     *  esperar: si no, muestra lo que el servidor mandó sin filtrar y lo
     *  corrige un instante después. Mismo contrato que `ConsentContext.ready`. */
    ready: boolean;
    savedGames: SavedGame[];
    isSaved: (gameId: number) => boolean;
    toggleSaved: (gameId: number) => void;
    removeSaved: (gameId: number) => void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
    const [searchQuery, setSearchQuery] = useState('');
    const [condition, setConditionState] = useState<ConditionFilter>('all');
    const [format, setFormatState] = useState<FormatFilter>('all');
    const [digital, setDigitalState] = useState<DigitalFilter>('all');
    // Por defecto se ven todas las tiendas: quien no quiera importaciones las
    // apaga. Arrancar apagado escondería catálogo al visitante nuevo.
    const [includeInternational, setIncludeInternationalState] = useState(true);
    const [includeNational, setIncludeNationalState] = useState(true);
    const [includeDigitalStores, setIncludeDigitalStoresState] = useState(true);
    const [region, setRegionState] = useState<RegionCode | null>(null);
    const [savedGames, setSavedGamesState] = useState<SavedGame[]>([]);
    const [ready, setReady] = useState(false);

    /* Los valores persistidos se leen DESPUÉS de montar, para que el marcado del
       servidor y el del cliente coincidan en la hidratación. Lo que evita el
       parpadeo no es leerlos antes —no se puede— sino que quien depende de
       ellos espere a `ready`, y que el script del <head> tape mientras tanto. */
    useEffect(() => {
        // La cookie manda: es lo que ya leyeron el servidor y el script del
        // <head>, así que seguirla garantiza que los tres coincidan.
        // localStorage queda de respaldo para quien guardó su preferencia antes
        // de que existiera la cookie.
        const stored = window.localStorage.getItem(CONDITION_STORAGE_KEY);
        const storedFormat = window.localStorage.getItem(FORMAT_STORAGE_KEY);
        const storedDigital = window.localStorage.getItem(DIGITAL_STORAGE_KEY);
        const legacy: Prefs = {
            condition: stored === 'new' || stored === 'used' ? stored : DEFAULT_PREFS.condition,
            format:
                storedFormat === 'physical' || storedFormat === 'digital'
                    ? storedFormat
                    : DEFAULT_PREFS.format,
            digital: storedDigital === 'store' || storedDigital === 'key' ? storedDigital : 'all',
            international: window.localStorage.getItem(INTERNATIONAL_STORAGE_KEY) !== 'false',
            national: window.localStorage.getItem(NATIONAL_STORAGE_KEY) !== 'false',
            digitalStores: window.localStorage.getItem(DIGITAL_STORES_STORAGE_KEY) !== 'false',
            // parsePrefs descarta lo que no sea una región válida.
            region: parsePrefs(
                JSON.stringify({ region: window.localStorage.getItem(REGION_STORAGE_KEY) }),
            ).region,
        };
        const cookie = readCookie(PREFS_COOKIE);
        const prefs = cookie ? parsePrefs(cookie) : legacy;

        setConditionState(prefs.condition);
        setFormatState(prefs.format);
        setDigitalState(prefs.digital);
        setIncludeInternationalState(prefs.international);
        setIncludeNationalState(prefs.national);
        setIncludeDigitalStoresState(prefs.digitalStores);
        setRegionState(prefs.region);
        if (!cookie) writePrefsCookie(prefs);   // migración desde localStorage
        setReady(true);
    }, []);

    /* Los dos filtros viajan juntos en una sola cookie, pero cada uno tiene su
       propio setter, y los setters son estables a propósito (deps vacías: el
       Provider envuelve toda la app y recrearlos re-renderizaría el árbol
       entero). Estas refs les dan el valor del OTRO filtro sin capturarlo. */
    const conditionRef = useRef(condition);
    const formatRef = useRef(format);
    const digitalRef = useRef(digital);
    const includeInternationalRef = useRef(includeInternational);
    const includeNationalRef = useRef(includeNational);
    const includeDigitalStoresRef = useRef(includeDigitalStores);
    const regionRef = useRef(region);
    useEffect(() => {
        conditionRef.current = condition;
        formatRef.current = format;
        digitalRef.current = digital;
        includeInternationalRef.current = includeInternational;
        includeNationalRef.current = includeNational;
        includeDigitalStoresRef.current = includeDigitalStores;
        regionRef.current = region;
    }, [condition, format, digital, includeInternational, includeNational, includeDigitalStores, region]);

    // Escribe la cookie ENTERA con el valor vigente de cada filtro y el cambio
    // de quien llama. Es el único sitio que enumera los siete campos del lado
    // del contexto: un setter nuevo ya no puede olvidarse de uno.
    const writeCookie = useCallback((patch: Partial<Prefs>) => {
        writePrefsCookie({
            condition: conditionRef.current,
            format: formatRef.current,
            digital: digitalRef.current,
            international: includeInternationalRef.current,
            national: includeNationalRef.current,
            digitalStores: includeDigitalStoresRef.current,
            region: regionRef.current,
            ...patch,
        });
    }, []);

    /* El atributo lo pone el script del <head> antes de la primera pintura y lo
       quita React cuando ya puede renderizar con la preferencia correcta. Entre
       ambos momentos el CSS mantiene ocultos los bloques que dependen de los
       filtros (ver globals.css). */
    useEffect(() => {
        if (ready) document.documentElement.removeAttribute('data-prefs');
    }, [ready]);

    useEffect(() => {
        try {
            const stored = window.localStorage.getItem(SAVED_GAMES_STORAGE_KEY);
            if (stored) {
                const parsed = JSON.parse(stored);
                // Solo id + savedAt: descarta cualquier campo viejo (image, min_price, ...)
                // que haya quedado de versiones anteriores que congelaban el snapshot.
                if (Array.isArray(parsed)) {
                    setSavedGamesState(
                        parsed
                            .filter((g) => g && typeof g.id === 'number')
                            .map((g) => ({ id: g.id, savedAt: g.savedAt ?? new Date().toISOString() })),
                    );
                }
            }
        } catch {
            // corrupt data or storage unavailable — ignore, stay with empty defaults
        }
    }, []);

    // Callbacks estables + value memoizado: el Provider envuelve toda la app
    // (layout.tsx), así que un value nuevo en cada render re-renderizaba el
    // árbol completo en cada tecla de búsqueda o clic del toggle de condición,
    // bloqueando el hilo antes de que saliera el fetch.
    const setCondition = useCallback((c: ConditionFilter) => {
        setConditionState(c);
        window.localStorage.setItem(CONDITION_STORAGE_KEY, c);
        writeCookie({ condition: c });
    }, [writeCookie]);

    const setFormat = useCallback((f: FormatFilter) => {
        setFormatState(f);
        window.localStorage.setItem(FORMAT_STORAGE_KEY, f);
        writeCookie({ format: f });
    }, [writeCookie]);

    const setDigital = useCallback((f: DigitalFilter) => {
        setDigitalState(f);
        window.localStorage.setItem(DIGITAL_STORAGE_KEY, f);
        writeCookie({ digital: f });
    }, [writeCookie]);

    const setIncludeInternational = useCallback((v: boolean) => {
        setIncludeInternationalState(v);
        window.localStorage.setItem(INTERNATIONAL_STORAGE_KEY, String(v));
        writeCookie({ international: v });
    }, [writeCookie]);

    const setIncludeNational = useCallback((v: boolean) => {
        setIncludeNationalState(v);
        window.localStorage.setItem(NATIONAL_STORAGE_KEY, String(v));
        writeCookie({ national: v });
    }, [writeCookie]);

    const setIncludeDigitalStores = useCallback((v: boolean) => {
        setIncludeDigitalStoresState(v);
        window.localStorage.setItem(DIGITAL_STORES_STORAGE_KEY, String(v));
        writeCookie({ digitalStores: v });
    }, [writeCookie]);

    const setRegion = useCallback((r: RegionCode | null) => {
        setRegionState(r);
        if (r) window.localStorage.setItem(REGION_STORAGE_KEY, r);
        else window.localStorage.removeItem(REGION_STORAGE_KEY);
        writeCookie({ region: r });
    }, [writeCookie]);

    const persistSavedGames = useCallback((games: SavedGame[]) => {
        setSavedGamesState(games);
        try {
            window.localStorage.setItem(SAVED_GAMES_STORAGE_KEY, JSON.stringify(games));
        } catch {
            // private browsing / quota exceeded — state still updates in-memory for this session
        }
    }, []);

    const isSaved = useCallback((gameId: number) => savedGames.some((g) => g.id === gameId), [savedGames]);

    const toggleSaved = useCallback((gameId: number) => {
        if (savedGames.some((g) => g.id === gameId)) {
            persistSavedGames(savedGames.filter((g) => g.id !== gameId));
        } else {
            persistSavedGames([{ id: gameId, savedAt: new Date().toISOString() }, ...savedGames]);
        }
    }, [savedGames, persistSavedGames]);

    const removeSaved = useCallback((gameId: number) => {
        persistSavedGames(savedGames.filter((g) => g.id !== gameId));
    }, [savedGames, persistSavedGames]);

    const value = useMemo(
        () => ({
            searchQuery,
            setSearchQuery,
            condition,
            setCondition,
            format,
            setFormat,
            digital,
            setDigital,
            conditionParam: conditionParamFor(format, condition, digital),
            includeInternational,
            setIncludeInternational,
            includeNational,
            setIncludeNational,
            includeDigitalStores,
            setIncludeDigitalStores,
            region,
            setRegion,
            sellerLocationsParam: sellerLocationsFor({
                condition, format, digital, international: includeInternational, national: includeNational,
                digitalStores: includeDigitalStores, region,
            }),
            ready,
            savedGames,
            isSaved,
            toggleSaved,
            removeSaved,
        }),
        [
            searchQuery, condition, setCondition, format, setFormat, digital, setDigital,
            includeInternational, setIncludeInternational,
            includeNational, setIncludeNational, includeDigitalStores, setIncludeDigitalStores,
            region, setRegion, ready,
            savedGames, isSaved, toggleSaved, removeSaved,
        ],
    );

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
    const ctx = useContext(AppContext);
    if (!ctx) throw new Error('useApp must be used within AppProvider');
    return ctx;
}
