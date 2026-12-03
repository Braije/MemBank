export function createSessions() {
  const sessions = new Map();

  return {
    create(id) {
      const session = { project: null };
      sessions.set(id, session);
      return session;
    },
    get(id) {
      return id ? sessions.get(id) : undefined;
    },
    remove(id) {
      if (id) sessions.delete(id);
    },
  };
}
