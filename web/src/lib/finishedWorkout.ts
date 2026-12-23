// "Done" on the finish screen, even with sets left open: the home screen then stops offering to continue. Only the
// latest one matters, and only for the day it was done on this phone, so it is not part of the log itself.
const KEY = 'liftlog.finishedWorkout'

export const markFinished = (workoutId: number) => localStorage.setItem(KEY, String(workoutId))
export const isMarkedFinished = (workoutId: number) => localStorage.getItem(KEY) === String(workoutId)
