// Görevler ekranı: [Türkçe, English, Deutsch]
export const tasksMessages = {
  'tasks.title': ['Görevler', 'Tasks', 'Aufgaben'],
  'tasks.hint': [
    'Kasadaki tüm - [ ] ve - [x] maddeleri tek listede toplanır.',
    'All - [ ] and - [x] items across your vault in one place.',
    'Alle - [ ]- und - [x]-Einträge im Tresor an einem Ort.'
  ],
  'tasks.summary': [
    '{open} açık · {done} tamamlanan',
    '{open} open · {done} completed',
    '{open} offen · {done} erledigt'
  ],
  'tasks.group.overdue': ['Gecikmiş', 'Overdue', 'Überfällig'],
  'tasks.group.today': ['Bugün', 'Today', 'Heute'],
  'tasks.group.upcoming': ['Yaklaşan', 'Upcoming', 'Demnächst'],
  'tasks.group.undated': ['Tarihsiz', 'Undated', 'Ohne Datum'],
  'tasks.group.done': ['Tamamlanan', 'Completed', 'Erledigt'],
  'tasks.filterTag': ['Etikete göre filtrele', 'Filter by tag', 'Nach Tag filtern'],
  'tasks.filterNote': ['Nota göre filtrele', 'Filter by note', 'Nach Notiz filtern'],
  'tasks.allTags': ['Tüm etiketler', 'All tags', 'Alle Tags'],
  'tasks.allNotes': ['Tüm notlar', 'All notes', 'Alle Notizen'],
  'tasks.clearFilters': ['Filtreleri temizle', 'Clear filters', 'Filter zurücksetzen'],
  'tasks.empty': [
    'Henüz görev yok. Bir nota - [ ] yazarak başlayabilirsin.',
    'No tasks yet. Type - [ ] in any note to start.',
    'Noch keine Aufgaben. Schreibe - [ ] in eine Notiz, um zu beginnen.'
  ],
  'tasks.noMatch': [
    'Seçili filtrelere uyan görev yok.',
    'No tasks match the selected filters.',
    'Keine Aufgaben entsprechen den gewählten Filtern.'
  ],
  'tasks.lineChanged': [
    'Görev satırı değiştiği için liste yenilendi',
    'Task line changed on disk; list refreshed',
    'Aufgabenzeile wurde geändert; Liste aktualisiert'
  ],
  'tasks.priority.high': ['Yüksek öncelik', 'High priority', 'Hohe Priorität'],
  'tasks.priority.medium': ['Orta öncelik', 'Medium priority', 'Mittlere Priorität'],
  'tasks.priority.low': ['Düşük öncelik', 'Low priority', 'Niedrige Priorität']
} as const
