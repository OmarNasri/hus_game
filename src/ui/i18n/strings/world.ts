import type { StringTable } from '../index';

/**
 * World vocabulary: rooms (`room.<id>`, ids match layout config), starter conditions
 * (`condition.<id>`), roles, acuity levels and posts/zones.
 */
const table: StringTable = {
  en: {
    'room.entrance': 'Entrance',
    'room.corridor': 'Corridor',
    'room.waiting-room': 'Waiting room',
    'room.triage': 'Triage desk',
    'room.emergency': 'Emergency area',
    'room.ward': 'Ward',
    'room.supply-store': 'Supply cupboard',
    'room.staff-room': 'Staff room',

    'condition.minor-injury': 'Minor injury',
    'condition.infection': 'Infection',
    'condition.fracture': 'Fracture',
    'condition.cardiac-event': 'Cardiac event',

    'role.doctor': 'Doctor',
    'role.nurse': 'Nurse',
    'role.specialist': 'Specialist',
    'role.technician': 'Technician',

    'acuity.1': 'Immediate',
    'acuity.2': 'Urgent',
    'acuity.3': 'Non-urgent',

    'post.emergency': 'Emergency',
    'post.ward': 'Ward',
    'post.diagnostics': 'Diagnostics',
    'post.theatre': 'Theatre',
    'post.clinic': 'Clinic',
  },
  fi: {
    'room.entrance': 'Sisäänkäynti',
    'room.corridor': 'Käytävä',
    'room.waiting-room': 'Odotushuone',
    'room.triage': 'Triage-piste',
    'room.emergency': 'Päivystysalue',
    'room.ward': 'Vuodeosasto',
    'room.supply-store': 'Tarvikevarasto',
    'room.staff-room': 'Taukohuone',

    'condition.minor-injury': 'Lievä vamma',
    'condition.infection': 'Infektio',
    'condition.fracture': 'Murtuma',
    'condition.cardiac-event': 'Sydänkohtaus',

    'role.doctor': 'Lääkäri',
    'role.nurse': 'Hoitaja',
    'role.specialist': 'Erikoislääkäri',
    'role.technician': 'Teknikko',

    'acuity.1': 'Välitön',
    'acuity.2': 'Kiireellinen',
    'acuity.3': 'Kiireetön',

    'post.emergency': 'Päivystys',
    'post.ward': 'Vuodeosasto',
    'post.diagnostics': 'Diagnostiikka',
    'post.theatre': 'Leikkaussali',
    'post.clinic': 'Poliklinikka',
  },
};

export default table;
