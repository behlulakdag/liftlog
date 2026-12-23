import { replace, type RouteObject } from 'react-router'
import { RouteError } from '../components/RouteError'
import { WorkoutsPage } from '../pages/WorkoutsPage'
import {
  LazyGamePage,
  LazyLolMatchPage,
  LazyLolPlayerPage,
  LazyNutritionPage,
  LazyProfilePage,
  LazyProgressPage,
  LazyWorkoutDetailPage,
} from './LazyPages'

/** The pages under the bottom-nav layout. Exported on their own so a test can mount them without the app shell. */
export const pageRoutes: RouteObject[] = [
  // The start page stays in the entry chunk, so the first screen paints without waiting for a second request
  { path: '/', element: <WorkoutsPage /> },
  { path: '/workouts/:id', element: <LazyWorkoutDetailPage /> },
  { path: '/nutrition', element: <LazyNutritionPage /> },
  { path: '/progress', element: <LazyProgressPage /> },
  { path: '/game', element: <LazyGamePage /> },
  { path: '/game/:puuid', element: <LazyLolPlayerPage /> },
  // Two segments after /game, so it never collides with a player's puuid
  { path: '/game/match/:matchId', element: <LazyLolMatchPage /> },
  // Short invite links: the group view under it opens the join sheet
  { path: '/j/:code', loader: ({ params }) => replace(`/game?view=sport&join=${encodeURIComponent(params.code ?? '')}`), element: null },
  { path: '/profile', element: <LazyProfilePage /> },
  // Any other address: a page of our own with the bottom nav, not React Router's developer 404
  { path: '*', element: <RouteError notFound /> },
]
