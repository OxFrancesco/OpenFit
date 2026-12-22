/** Names for HKWorkoutActivityType raw values, which is all Apple Health reports for most workouts. */
const NAMES: Record<number, string> = {
  1: 'American football', 2: 'Archery', 3: 'Australian football', 4: 'Badminton', 5: 'Baseball', 6: 'Basketball', 7: 'Bowling', 8: 'Boxing',
  9: 'Climbing', 10: 'Cricket', 11: 'Cross training', 12: 'Curling', 13: 'Cycling', 16: 'Elliptical', 17: 'Equestrian', 18: 'Fencing', 19: 'Fishing',
  20: 'Functional strength training', 21: 'Golf', 22: 'Gymnastics', 23: 'Handball', 24: 'Hiking', 25: 'Hockey', 26: 'Hunting', 27: 'Lacrosse',
  28: 'Martial arts', 29: 'Mind and body', 31: 'Paddle sports', 32: 'Play', 33: 'Preparation and recovery', 34: 'Racquetball', 35: 'Rowing',
  36: 'Rugby', 37: 'Running', 38: 'Sailing', 39: 'Skating', 40: 'Snow sports', 41: 'Soccer', 42: 'Softball', 43: 'Squash', 44: 'Stair climbing',
  45: 'Surfing', 46: 'Swimming', 47: 'Table tennis', 48: 'Tennis', 49: 'Track and field', 50: 'Strength training', 51: 'Volleyball', 52: 'Walking',
  53: 'Water fitness', 54: 'Water polo', 55: 'Water sports', 56: 'Wrestling', 57: 'Yoga', 58: 'Barre', 59: 'Core training',
  60: 'Cross-country skiing', 61: 'Downhill skiing', 62: 'Flexibility', 63: 'HIIT', 64: 'Jump rope', 65: 'Kickboxing', 66: 'Pilates',
  67: 'Snowboarding', 68: 'Stairs', 69: 'Step training', 70: 'Wheelchair walk', 71: 'Wheelchair run', 72: 'Tai chi', 73: 'Mixed cardio',
  74: 'Hand cycling', 75: 'Disc sports', 76: 'Fitness gaming', 77: 'Cardio dance', 78: 'Social dance', 79: 'Pickleball', 80: 'Cooldown',
  82: 'Triathlon', 83: 'Transition', 84: 'Underwater diving',
};

export function healthKitWorkoutName(rawType: string) {
  return NAMES[Number(rawType)] ?? 'Workout';
}
