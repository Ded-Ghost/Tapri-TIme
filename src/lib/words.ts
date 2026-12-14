/** "1 friend", "3 friends". */
export const friends = (n: number) => `${n} friend${n === 1 ? "" : "s"}`;

/** Size of a gang, which always includes you: "Just you", "3 friends". */
export const gangSize = (n: number) => (n === 1 ? "Just you" : friends(n));
