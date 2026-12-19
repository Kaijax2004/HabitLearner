const sequelize = require('../config/db');
const User = require('./User');
const Habit = require('./Habit');
const HabitCheckIn = require('./HabitCheckIn');
const HabitComment = require('./HabitComment');
const Plan = require('./Plan');
const PlanBlock = require('./PlanBlock');
const PlanAiImageTask = require('./PlanAiImageTask');
const PlanAiVideoTask = require('./PlanAiVideoTask');
const Category = require('./Category');
const Icon = require('./Icon');
const NotificationSettings = require('./NotificationSettings');
const PrivacySettings = require('./PrivacySettings');
const VerifyCode = require('./VerifyCode');
const PomodoroPreference = require('./PomodoroPreference');
const PomodoroSession = require('./PomodoroSession');
const QuickCapture = require('./QuickCapture');
const ScheduleBlock = require('./ScheduleBlock');
const ReviewEntry = require('./ReviewEntry');
const WorkspaceState = require('./WorkspaceState');
const WorkspaceEvent = require('./WorkspaceEvent');
const WorkspaceMemory = require('./WorkspaceMemory');
const WorkspaceDecision = require('./WorkspaceDecision');
const WorkspaceAiProvider = require('./WorkspaceAiProvider');
const WorkspacePet = require('./WorkspacePet');
const WorkspacePetSetting = require('./WorkspacePetSetting');
const WorkspacePage = require('./WorkspacePage');
const WorkspaceBlock = require('./WorkspaceBlock');
const WorkspaceProperty = require('./WorkspaceProperty');
const WorkspaceDatabaseView = require('./WorkspaceDatabaseView');
const WorkspaceAiConversation = require('./WorkspaceAiConversation');
const WorkspaceBootstrapSnapshot = require('./WorkspaceBootstrapSnapshot');
const WorkspaceArchiveRecord = require('./WorkspaceArchiveRecord');
const UserSocialIdentity = require('./UserSocialIdentity');
const LoginLog = require('./LoginLog');
const ReviewCard = require('./ReviewCard');
const InterventionEvent = require('./InterventionEvent');
const AiQuota = require('./AiQuota');
const AiGenerationCache = require('./AiGenerationCache');
const socialModels = require('./social');

User.hasMany(Habit, { foreignKey: 'user_id', as: 'habits' });
Habit.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(Plan, { foreignKey: 'user_id', as: 'plans' });
Plan.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Habit.hasMany(HabitCheckIn, { foreignKey: 'habit_id', as: 'checkIns' });
HabitCheckIn.belongsTo(Habit, { foreignKey: 'habit_id', as: 'habit' });

Habit.hasMany(HabitComment, { foreignKey: 'habit_id', as: 'dailyComments' });
HabitComment.belongsTo(Habit, { foreignKey: 'habit_id', as: 'habit' });

Plan.hasMany(PlanBlock, { foreignKey: 'plan_id', as: 'blocks' });
PlanBlock.belongsTo(Plan, { foreignKey: 'plan_id', as: 'plan' });
Plan.hasMany(PlanAiImageTask, { foreignKey: 'plan_id', as: 'aiImageTasks' });
PlanAiImageTask.belongsTo(Plan, { foreignKey: 'plan_id', as: 'plan' });
Plan.hasMany(PlanAiVideoTask, { foreignKey: 'plan_id', as: 'aiVideoTasks' });
PlanAiVideoTask.belongsTo(Plan, { foreignKey: 'plan_id', as: 'plan' });

User.hasMany(PlanAiImageTask, { foreignKey: 'user_id', as: 'planAiImageTasks' });
PlanAiImageTask.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(PlanAiVideoTask, { foreignKey: 'user_id', as: 'planAiVideoTasks' });
PlanAiVideoTask.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(Category, { foreignKey: 'user_id', as: 'categories' });
Category.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(Icon, { foreignKey: 'user_id', as: 'icons' });
Icon.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasOne(NotificationSettings, { foreignKey: 'user_id', as: 'notificationSettings' });
NotificationSettings.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasOne(PrivacySettings, { foreignKey: 'user_id', as: 'privacySettings' });
PrivacySettings.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(UserSocialIdentity, { foreignKey: 'user_id', as: 'socialIdentities' });
UserSocialIdentity.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(LoginLog, { foreignKey: 'user_id', as: 'loginLogs' });
LoginLog.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasOne(PomodoroPreference, { foreignKey: 'user_id', as: 'pomodoroPreference' });
PomodoroPreference.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(PomodoroSession, { foreignKey: 'user_id', as: 'pomodoroSessions' });
PomodoroSession.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(QuickCapture, { foreignKey: 'user_id', as: 'quickCaptures' });
QuickCapture.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(ScheduleBlock, { foreignKey: 'user_id', as: 'scheduleBlocks' });
ScheduleBlock.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Plan.hasMany(ScheduleBlock, { foreignKey: 'plan_id', as: 'scheduleBlocks' });
ScheduleBlock.belongsTo(Plan, { foreignKey: 'plan_id', as: 'plan' });
PlanBlock.hasMany(ScheduleBlock, { foreignKey: 'plan_block_id', as: 'scheduleBlocks' });
ScheduleBlock.belongsTo(PlanBlock, { foreignKey: 'plan_block_id', as: 'planBlock' });

User.hasMany(ReviewEntry, { foreignKey: 'user_id', as: 'reviewEntries' });
ReviewEntry.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasOne(WorkspaceState, { foreignKey: 'user_id', as: 'workspaceState' });
WorkspaceState.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(WorkspaceEvent, { foreignKey: 'user_id', as: 'workspaceEvents' });
WorkspaceEvent.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(WorkspaceMemory, { foreignKey: 'user_id', as: 'workspaceMemories' });
WorkspaceMemory.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(WorkspaceDecision, { foreignKey: 'user_id', as: 'workspaceDecisions' });
WorkspaceDecision.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(WorkspaceAiProvider, { foreignKey: 'user_id', as: 'workspaceAiProviders' });
WorkspaceAiProvider.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(WorkspacePet, { foreignKey: 'user_id', as: 'workspacePets' });
WorkspacePet.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasOne(WorkspacePetSetting, { foreignKey: 'user_id', as: 'workspacePetSetting' });
WorkspacePetSetting.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
WorkspacePetSetting.belongsTo(WorkspacePet, { foreignKey: 'active_pet_id', as: 'activePet' });

User.hasMany(WorkspacePage, { foreignKey: 'user_id', as: 'workspacePages' });
WorkspacePage.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
WorkspacePage.belongsTo(WorkspacePage, { foreignKey: 'parent_id', as: 'parent' });
WorkspacePage.hasMany(WorkspacePage, { foreignKey: 'parent_id', as: 'children' });
WorkspacePage.hasMany(WorkspaceBlock, { foreignKey: 'page_id', as: 'editorBlocks' });
WorkspaceBlock.belongsTo(WorkspacePage, { foreignKey: 'page_id', as: 'page' });
WorkspacePage.hasMany(WorkspaceProperty, { foreignKey: 'page_id', as: 'propertiesList' });
WorkspaceProperty.belongsTo(WorkspacePage, { foreignKey: 'page_id', as: 'page' });
WorkspacePage.hasMany(WorkspaceDatabaseView, { foreignKey: 'page_id', as: 'databaseViews' });
WorkspaceDatabaseView.belongsTo(WorkspacePage, { foreignKey: 'page_id', as: 'page' });
WorkspaceBlock.hasMany(WorkspaceDatabaseView, { foreignKey: 'block_id', as: 'databaseViews' });
WorkspaceDatabaseView.belongsTo(WorkspaceBlock, { foreignKey: 'block_id', as: 'block' });
User.hasMany(WorkspaceAiConversation, { foreignKey: 'user_id', as: 'workspaceAiConversations' });
WorkspaceAiConversation.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Plan.hasMany(WorkspaceAiConversation, { foreignKey: 'plan_id', as: 'aiConversations' });
WorkspaceAiConversation.belongsTo(Plan, { foreignKey: 'plan_id', as: 'plan' });
User.hasMany(WorkspaceBootstrapSnapshot, { foreignKey: 'user_id', as: 'workspaceBootstrapSnapshots' });
WorkspaceBootstrapSnapshot.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(WorkspaceArchiveRecord, { foreignKey: 'user_id', as: 'workspaceArchiveRecords' });
WorkspaceArchiveRecord.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

module.exports = {
  sequelize,
  User,
  Habit,
  HabitCheckIn,
  HabitComment,
  Plan,
  PlanBlock,
  PlanAiImageTask,
  PlanAiVideoTask,
  Category,
  Icon,
  NotificationSettings,
  PrivacySettings,
  UserSocialIdentity,
  LoginLog,
  ReviewCard,
  InterventionEvent,
  AiQuota,
  AiGenerationCache,
  VerifyCode,
  PomodoroPreference,
  PomodoroSession,
  QuickCapture,
  ScheduleBlock,
  ReviewEntry,
  WorkspaceState,
  WorkspaceEvent,
  WorkspaceMemory,
  WorkspaceDecision,
  WorkspaceAiProvider,
  WorkspacePet,
  WorkspacePetSetting,
  WorkspacePage,
  WorkspaceBlock,
  WorkspaceProperty,
  WorkspaceDatabaseView,
  WorkspaceAiConversation,
  WorkspaceBootstrapSnapshot,
  WorkspaceArchiveRecord,
  ...socialModels
};
