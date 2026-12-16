import type { Translate } from '@dash/contract';

/**
 * The 40 bundled prompts, one literal `t()` call each so every key is static and German can replace the texts.
 * The server picks the index by date (see `promptIndex` in server/logic.ts); the length must stay `PROMPT_COUNT`.
 */
export function prompts(t: Translate): string[] {
  return [
    t('m.journal.prompt.1', 'What made you smile today?'),
    t('m.journal.prompt.2', 'What is one thing you are looking forward to?'),
    t('m.journal.prompt.3', 'Who helped you recently, and how?'),
    t('m.journal.prompt.4', 'What did you learn this week?'),
    t('m.journal.prompt.5', 'Describe a small moment you want to remember.'),
    t('m.journal.prompt.6', 'What is weighing on your mind right now?'),
    t('m.journal.prompt.7', 'What would make tomorrow a good day?'),
    t('m.journal.prompt.8', 'What are you proud of lately?'),
    t('m.journal.prompt.9', 'Which task are you avoiding, and why?'),
    t('m.journal.prompt.10', 'What gave you energy today?'),
    t('m.journal.prompt.11', 'What drained your energy today?'),
    t('m.journal.prompt.12', 'Write about a place where you feel calm.'),
    t('m.journal.prompt.13', 'What is something you did well today?'),
    t('m.journal.prompt.14', 'Whom would you like to thank?'),
    t('m.journal.prompt.15', 'What is one thing you would change about today?'),
    t('m.journal.prompt.16', 'What does a perfect ordinary day look like?'),
    t('m.journal.prompt.17', 'What are you curious about at the moment?'),
    t('m.journal.prompt.18', 'Which habit would you like to build?'),
    t('m.journal.prompt.19', 'What did you do for yourself today?'),
    t('m.journal.prompt.20', 'Describe how your body feels right now.'),
    t('m.journal.prompt.21', 'What is a worry you can let go of?'),
    t('m.journal.prompt.22', 'What is a recent kindness you noticed?'),
    t('m.journal.prompt.23', 'What made today different from yesterday?'),
    t('m.journal.prompt.24', 'What is one goal for this week?'),
    t('m.journal.prompt.25', 'What are you grateful for in your home?'),
    t('m.journal.prompt.26', 'Which meal did you enjoy most lately?'),
    t('m.journal.prompt.27', 'What did you hear or read that stayed with you?'),
    t('m.journal.prompt.28', 'How did you handle a difficult moment recently?'),
    t('m.journal.prompt.29', 'What would you tell your past self from a year ago?'),
    t('m.journal.prompt.30', 'What is a skill you would like to practise?'),
    t('m.journal.prompt.31', 'Who would you like to spend more time with?'),
    t('m.journal.prompt.32', 'What is one thing that went better than expected?'),
    t('m.journal.prompt.33', 'What are you tired of, and what could replace it?'),
    t('m.journal.prompt.34', 'Describe the weather and how it affects your mood.'),
    t('m.journal.prompt.35', 'What is a small win from today?'),
    t('m.journal.prompt.36', 'What do you need more of right now?'),
    t('m.journal.prompt.37', 'What do you need less of right now?'),
    t('m.journal.prompt.38', 'Which part of your day was the best?'),
    t('m.journal.prompt.39', 'What are you looking forward to this month?'),
    t('m.journal.prompt.40', 'What is something beautiful you saw today?'),
  ];
}
