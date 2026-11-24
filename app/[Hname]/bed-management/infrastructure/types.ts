export type HierarchyData = {
  buildings: Array<Record<string, unknown>>;
  floors: Array<Record<string, unknown>>;
  floorDepartments: Array<Record<string, unknown>>;
  wardInstances: Array<Record<string, unknown>>;
  rooms: Array<Record<string, unknown>>;
  beds: Array<Record<string, unknown>>;
};

export type RoomConfig = {
  id: string;
  name: string;
  type: string;
  purpose: string;
  capacity: number;
  bedCount: number;
  bedType?: string;
  wardType?: string;
  hasBathroom?: boolean;
  hasVentilator?: boolean;
  hasMonitor?: boolean;
};

export type DepartmentConfig = {
  id: string;
  departmentName: string;
  departmentCode?: string;
  hasClinic?: boolean;
  clinicsCount?: number;
  doctorRoomsCount?: number;
  nurseStationsCount?: number;
  procedureRoomsCount?: number;
  hasICU?: boolean;
  icuWardsCount?: number;
  xrayRoomsCount?: number;
  mriRoomsCount?: number;
  ctScanRoomsCount?: number;
  ultrasoundRoomsCount?: number;
  dispensingCountersCount?: number;
  medicineStoreCount?: number;
  billingCountersCount?: number;
  sampleCollectionCount?: number;
  testingLabsCount?: number;
  reportCounterCount?: number;
  wards: Array<{
    id: string;
    wardType: string;
    roomsCount: number;
    bedsPerRoom: number;
    roomType: string;
    hasBathroom?: boolean;
    hasVentilator?: boolean;
    hasMonitor?: boolean;
  }>;
  rooms: RoomConfig[];
};

export type FloorConfig = {
  id: string;
  floorNumber: number;
  floorName: string;
  selectedDeptNames: string[];
  departments: DepartmentConfig[];
};

export type BuildingConfig = {
  id: string;
  name: string;
  code: string;
  description: string;
  floorsCount: number;
  floors: FloorConfig[];
};

export type WardConfig = {
  wardType: string;
  enabled: boolean;
  allocationType?: "rooms" | "beds";
  roomCount: number;
  bedsPerRoom: number;
  roomType: string;
  roomPattern: string;
  bedPattern: string;
  rate: number;
};

export type DeptCustomConfig = {
  wards: Record<string, WardConfig>;
  hasClinics?: boolean;
  clinicCount?: number;
  hasDoctorRooms?: boolean;
  doctorRoomCount?: number;
  hasNurseStation?: boolean;
  nurseStationCount?: number;
  hasProcedureRoom?: boolean;
  procedureRoomCount?: number;
  hasWaitingArea?: boolean;
  waitingCapacity?: number;
  hasSampleBooth?: boolean;
  sampleBoothCount?: number;
  hasTestingLab?: boolean;
  testingLabCount?: number;
  hasReportCounter?: boolean;
  reportCounterCount?: number;
  hasXray?: boolean;
  xrayCount?: number;
  hasMri?: boolean;
  mriCount?: number;
  hasCtScan?: boolean;
  ctScanCount?: number;
};

export type GeneratedBed = {
  id: string;
  bedNumber: string;
  bedType: string;
  charge: number;
  status: string;
  equipment?: string;
};

export type GeneratedRoom = {
  id: string;
  roomNumber: string;
  roomType: string;
  roomPurpose: string;
  capacity: number;
  rate: number;
  status?: string;
  beds: GeneratedBed[];
};

export type GeneratedWard = {
  id: string;
  wardName: string;
  wardType: string;
  allocationType?: "rooms" | "beds";
  description?: string;
  status: "Enabled" | "Disabled";
  rooms: GeneratedRoom[];
  roomsCountInput?: number;
  bedsPerRoomInput?: number;
  roomTypeInput?: string;
  bedsCountInput?: number;
};

export type GeneratedDept = {
  departmentName: string;
  wards: GeneratedWard[];
};

export type GeneratedFloor = {
  floorId: string;
  floorNumber: number;
  floorName: string;
  departments: GeneratedDept[];
};

export type GeneratedBuilding = {
  buildingId: string;
  buildingName: string;
  buildingCode: string;
  floors: GeneratedFloor[];
};

export type GeneratorResult = {
  buildings: number;
  floors: number;
  departments: number;
  wards: number;
  rooms: number;
  beds: number;
};

export type RehydrateHierarchyPayload = {
  buildings?: Array<{
    id: number | string;
    building_name: string;
    code?: string | null;
    description?: string | null;
  }>;
  floors?: Array<{
    id: number | string;
    building_id?: number | string | null;
    building?: string | null;
    floor_number: number | string;
    floor_name: string;
  }>;
  floorDepartments?: Array<{
    id: number | string;
    floor_id: number | string;
    department_name: string;
  }>;
  wardInstances?: Array<{
    id: number | string;
    floor_dept_assignment_id?: number | string | null;
    building_name?: string | null;
    floor_name?: string | null;
    department_name?: string | null;
    ward_type: string;
  }>;
  rooms?: Array<{
    id: number | string;
    ward_instance_id?: number | string | null;
    building_name?: string | null;
    floor_name?: string | null;
    department_name?: string | null;
    ward_name?: string | null;
    room_type?: string | null;
    room_purpose?: string | null;
    description?: string | null;
    code?: string | null;
    capacity?: number | string | null;
    rate?: number | string | null;
    status?: string | null;
  }>;
  beds?: Array<{
    id: number | string;
    room_id?: number | string | null;
    bed_number?: string | null;
    description?: string | null;
    bed_type?: string | null;
    charge?: number | string | null;
    status?: string | null;
  }>;
};
