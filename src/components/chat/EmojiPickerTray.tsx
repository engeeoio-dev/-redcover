import React, { useState, useMemo } from 'react';
import { Search, Smile, Heart, ThumbsUp, BookOpen, PartyPopper, Sparkles, X } from 'lucide-react';

interface EmojiPickerTrayProps {
  onSelectEmoji: (emoji: string) => void;
  onClose?: () => void;
  title?: string;
  className?: string;
}

interface EmojiCategory {
  id: string;
  name: string;
  icon: React.ReactNode;
  emojis: string[];
}

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'popular',
    name: 'Top Picks',
    icon: <Sparkles className="w-3.5 h-3.5" />,
    emojis: [
      '❤️', '👍', '🔥', '😂', '😮', '👏', '🙏', '😍', '🥺', '🎉',
      '✨', '🙌', '💯', '🥰', '😎', '🤔', '☕', '📚', '🌟', '💡',
      '😭', '🥹', '🫶', '❤️‍🔥'
    ],
  },
  {
    id: 'smileys',
    name: 'Smileys',
    icon: <Smile className="w-3.5 h-3.5" />,
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃',
      '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😋',
      '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐',
      '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌',
      '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧',
      '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐',
      '🥹', '😭', '😢', '😥', '😰', '😨', '😱', '😡', '🤬', '😤',
      '💀', '🤡', '🫠', '🫡'
    ],
  },
  {
    id: 'gestures',
    name: 'Gestures',
    icon: <ThumbsUp className="w-3.5 h-3.5" />,
    emojis: [
      '👍', '👎', '👊', '✊', '🤛', '🤜', '🤞', '✌️', '🤟', '🤘',
      '👌', '🤌', '🤏', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚',
      '🖐️', '🖖', '👋', '🤙', '💪', '🦾', '🙏', '👏', '🙌', '👐',
      '🤲', '🤝', '✍️', '💅', '🤳', '🫶', '🫂'
    ],
  },
  {
    id: 'hearts',
    name: 'Hearts',
    icon: <Heart className="w-3.5 h-3.5" />,
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔',
      '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '💌',
      '❤️‍🔥', '💋', '🌹', '🥀', '🌺', '🌸', '🌼', '💐', '✨', '⭐', '🌟', '💫'
    ],
  },
  {
    id: 'reading',
    name: 'Books',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    emojis: [
      '📚', '📖', '📕', '📗', '📘', '📙', '📓', '📔', '📒', '📑',
      '📜', '📝', '✏️', '✒️', '🖋️', '🔍', '🔎', '💡', '🧠', '🧐',
      '☕', '🍵', '🎧', '🎵', '🎓', '👓', '🕰️', '🕯️', '🔖'
    ],
  },
  {
    id: 'celebrate',
    name: 'Fun',
    icon: <PartyPopper className="w-3.5 h-3.5" />,
    emojis: [
      '🎉', '🎊', '🎈', '🎂', '🍰', '🧁', '🍾', '🥂', '🍻', '🍺',
      '🍹', '🍸', '🔥', '💥', '🌈', '☀️', '🌙', '🪐', '🚀', '🏆',
      '🥇', '🥈', '🥉', '🎯', '🎮', '🎲', '🎨', '🎭', '🎬', '🎤'
    ],
  },
];

const EMOJI_KEYWORDS: Record<string, string> = {
  '😀': 'grin happy smile joy cheerful khush',
  '😃': 'grin happy smile open joy',
  '😄': 'smile happy laugh joy glad',
  '😁': 'grin beam smile teeth happy',
  '😆': 'laugh xd haha happy giggle',
  '😅': 'sweat smile nervous laugh relief haha',
  '🤣': 'rofl laugh rolling funny haha lol',
  '😂': 'laugh joy tears funny lol haha comedy',
  '🙂': 'smile slight okay fine gentle',
  '🙃': 'upside down silly sarcasm',
  '😉': 'wink flirt playful',
  '😊': 'blush smile warm happy cute shy',
  '😇': 'angel halo innocent sweet blessed',
  '🥰': 'love hearts adore cute crush pyar',
  '😍': 'heart eyes love crush wow adore pyar',
  '🤩': 'star struck excited wow amazing',
  '😘': 'kiss blow heart love',
  '😗': 'kiss',
  '😚': 'kiss blush closed eyes',
  '😋': 'yum delicious tasty food',
  '😛': 'tongue playful silly',
  '😜': 'wink tongue crazy silly playful',
  '🤪': 'zany crazy goofy wild',
  '😝': 'tongue squint silly',
  '🤑': 'money rich dollar cash paisa',
  '🤗': 'hug warm open hands care',
  '🤭': 'giggle oops shy hand mouth',
  '🤫': 'shh quiet secret silent',
  '🤔': 'think hmm wonder question',
  '🤐': 'zipper mouth secret quiet',
  '🤨': 'eyebrow suspicious doubt',
  '😐': 'neutral flat poker face',
  '😑': 'expressionless blank tired',
  '😶': 'no mouth silent speechless',
  '😏': 'smirk sly cool flirt',
  '😒': 'unamused annoyed side eye',
  '🙄': 'eye roll annoyed whatever',
  '😬': 'grimace awkward nervous yikes',
  '🤥': 'lie pinocchio',
  '😌': 'relieved calm peace relaxed',
  '😔': 'pensive sad down sorry udas',
  '😪': 'sleepy tired tear',
  '🤤': 'drool yum hungry',
  '😴': 'sleep zzz tired night',
  '😷': 'mask sick ill',
  '🤒': 'sick fever thermometer',
  '🤕': 'hurt bandage injured',
  '🤢': 'sick nauseous gross',
  '🤮': 'vomit puke sick gross',
  '🤧': 'sneeze cold tissue',
  '🥵': 'hot heat sweat',
  '🥶': 'cold freeze ice',
  '🥴': 'woozy dizzy drunk',
  '😵': 'dizzy shocked knockout',
  '🤯': 'mind blown explode shock',
  '🤠': 'cowboy hat yeehaw',
  '🥳': 'party celebrate birthday congrats',
  '😎': 'cool sunglasses swag chill',
  '🤓': 'nerd geek glasses smart study',
  '🧐': 'monocle inspect curious smart',
  '🥹': 'holding tears emotional proud cute touched',
  '😭': 'cry sob sad tears rona emotional',
  '😢': 'cry sad tear rona',
  '😥': 'sad sweat disappointed',
  '😰': 'anxious sweat scared',
  '😨': 'fearful scared shock',
  '😱': 'scream shock omg horror',
  '😡': 'angry mad rage red gussa',
  '🤬': 'swear angry mad curse gussa',
  '😤': 'triumph huff mad frustrated',
  '💀': 'skull dead lol rip',
  '🤡': 'clown joke silly',
  '🫠': 'melt embarrassed awkward',
  '🫡': 'salute respect yes sir',
  '👍': 'thumbs up like yes ok good nice',
  '👎': 'thumbs down dislike no bad',
  '👊': 'fist bump punch bro',
  '✊': 'fist power solidarity',
  '🤛': 'fist bump left',
  '🤜': 'fist bump right',
  '🤞': 'fingers crossed luck hope',
  '✌️': 'peace victory two',
  '🤟': 'love you rock hand',
  '🤘': 'rock metal sign',
  '👌': 'ok perfect nice mast',
  '🤌': 'pinched fingers chef kiss',
  '🤏': 'tiny little small',
  '👈': 'point left',
  '👉': 'point right',
  '👆': 'point up',
  '👇': 'point down',
  '☝️': 'one point up',
  '✋': 'stop high five hand',
  '🤚': 'raised back hand',
  '🖐️': 'hand five stop',
  '🖖': 'vulcan salute',
  '👋': 'wave hi hello bye',
  '🤙': 'call me shaka chill',
  '💪': 'muscle strong gym power',
  '🦾': 'robot arm strong',
  '🙏': 'pray please thank you namaste sorry',
  '👏': 'clap applause bravo congrats',
  '🙌': 'raise hands hooray celebrate',
  '👐': 'open hands',
  '🤲': 'palms up dua pray',
  '🤝': 'handshake deal agree friend',
  '✍️': 'write writing author note',
  '💅': 'nails sass slay',
  '🤳': 'selfie phone',
  '🫶': 'heart hands love care support',
  '🫂': 'hug embrace comfort support',
  '❤️': 'red heart love pyar dil',
  '🧡': 'orange heart love',
  '💛': 'yellow heart friendship',
  '💚': 'green heart',
  '💙': 'blue heart trust',
  '💜': 'purple heart',
  '🖤': 'black heart dark',
  '🤍': 'white heart pure',
  '🤎': 'brown heart',
  '💔': 'broken heart sad breakup',
  '❣️': 'heart exclamation love',
  '💕': 'two hearts love cute',
  '💞': 'revolving hearts love',
  '💓': 'beating heart love',
  '💗': 'growing heart love',
  '💖': 'sparkling heart love',
  '💘': 'cupid arrow heart love',
  '💝': 'gift heart love',
  '💟': 'heart decoration',
  '💌': 'love letter message',
  '❤️‍🔥': 'heart on fire passion love',
  '💋': 'kiss lips',
  '🌹': 'rose flower love romantic',
  '🥀': 'wilted rose sad',
  '🌺': 'hibiscus flower',
  '🌸': 'cherry blossom flower pink',
  '🌼': 'blossom flower',
  '💐': 'bouquet flowers gift',
  '✨': 'sparkles magic shine star',
  '⭐': 'star favorite',
  '🌟': 'glowing star shine',
  '💫': 'dizzy star magic',
  '💯': '100 hundred perfect facts',
  '📚': 'books library read study novel',
  '📖': 'open book read story',
  '📕': 'red book',
  '📗': 'green book',
  '📘': 'blue book',
  '📙': 'orange book',
  '📓': 'notebook journal',
  '📔': 'notebook cover',
  '📒': 'ledger notes',
  '📑': 'bookmark tabs',
  '📜': 'scroll story history',
  '📝': 'memo write note',
  '✏️': 'pencil write draw',
  '✒️': 'pen nib write',
  '🖋️': 'fountain pen write',
  '🔍': 'search zoom',
  '🔎': 'search zoom',
  '💡': 'idea bulb light smart',
  '🧠': 'brain smart think mind',
  '☕': 'coffee tea chai drink',
  '🍵': 'tea matcha chai',
  '🎧': 'headphones music audio listen',
  '🎵': 'music note song',
  '🎓': 'graduation study degree',
  '👓': 'glasses read',
  '🕰️': 'clock time',
  '🕯️': 'candle mood vibe',
  '🔖': 'bookmark save',
  '🎉': 'party popper celebrate congrats happy new year',
  '🎊': 'confetti ball party',
  '🎈': 'balloon birthday party',
  '🎂': 'birthday cake',
  '🍰': 'cake slice sweet',
  '🧁': 'cupcake sweet',
  '🍾': 'champagne celebrate',
  '🥂': 'cheers toast celebrate',
  '🍻': 'beers cheers',
  '🍺': 'beer',
  '🍹': 'drink cocktail',
  '🍸': 'cocktail',
  '🔥': 'fire lit hot flame aag',
  '💥': 'boom explosion bang',
  '🌈': 'rainbow pride color',
  '☀️': 'sun sunny morning',
  '🌙': 'moon night sleep',
  '🪐': 'planet space',
  '🚀': 'rocket launch fast space',
  '🏆': 'trophy winner cup',
  '🥇': 'gold medal first win',
  '🥈': 'silver medal second',
  '🥉': 'bronze medal third',
  '🎯': 'target goal bullseye',
  '🎮': 'game gaming controller',
  '🎲': 'dice game luck',
  '🎨': 'art paint color draw',
  '🎭': 'drama theater acting',
  '🎬': 'movie film clapper',
  '🎤': 'mic sing song karaoke',
};

export const EmojiPickerTray: React.FC<EmojiPickerTrayProps> = ({
  onSelectEmoji,
  onClose,
  title = 'Reactions & Emojis',
  className = '',
}) => {
  const [activeCategory, setActiveCategory] = useState<string>('popular');
  const [search, setSearch] = useState<string>('');

  const displayedEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      const unique = Array.from(new Set(EMOJI_CATEGORIES.flatMap((c) => c.emojis)));
      return unique.filter((emoji) => {
        if (emoji.includes(q)) return true;
        const catName = EMOJI_CATEGORIES.find((c) => c.emojis.includes(emoji))?.name.toLowerCase() || '';
        const keywords = `${EMOJI_KEYWORDS[emoji] || ''} ${catName}`;
        return terms.every((term) => keywords.includes(term));
      });
    }
    const cat = EMOJI_CATEGORIES.find((c) => c.id === activeCategory);
    return cat ? cat.emojis : EMOJI_CATEGORIES[0].emojis;
  }, [search, activeCategory]);

  return (
    <div
      className={`w-80 rounded-2xl bg-white dark:bg-[#1A1A22] border border-[#E5E5EB] dark:border-[#2C2C3A] shadow-2xl overflow-hidden flex flex-col z-50 animate-in fade-in zoom-in-95 duration-150 ${className}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2 border-b border-[#E5E5EB]/60 dark:border-[#262634]">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#202020] dark:text-[#F4F4F6]">
          <Smile className="w-4 h-4 text-[#E43136]" />
          <span>{title}</span>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-1 rounded-md text-[#8E8E98] hover:text-[#202020] dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Search Input */}
      <div className="px-3 py-2 border-b border-[#E5E5EB]/60 dark:border-[#262634] bg-[#FAFAFB] dark:bg-[#14141B]">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#8E8E98] absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search emoji (love, laugh, fire...)"
            className="w-full pl-8 pr-7 py-1 text-xs rounded-lg bg-white dark:bg-[#20202B] border border-[#E5E5EB] dark:border-[#2E2E3E] text-[#202020] dark:text-[#F4F4F6] outline-none focus:border-[#E43136] transition-colors placeholder:text-[#9A9AA6]"
            autoFocus
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 text-[#8E8E98] hover:text-[#202020] dark:hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs (hidden during search) */}
      {!search && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-[#E5E5EB]/60 dark:border-[#262634] bg-white dark:bg-[#1A1A22] overflow-x-auto no-scrollbar">
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeCategory === cat.id
                  ? 'bg-[#E43136] text-white'
                  : 'text-[#6E6E77] dark:text-[#9E9EA8] hover:bg-[#F4F4F6] dark:hover:bg-[#252532]'
              }`}
            >
              {cat.icon}
              <span>{cat.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Emoji Grid */}
      <div className="p-2.5 grid grid-cols-7 gap-1 max-h-56 overflow-y-auto no-scrollbar">
        {displayedEmojis.length > 0 ? (
          displayedEmojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSelectEmoji(emoji)}
              className="h-9 w-9 flex items-center justify-center rounded-lg text-lg hover:bg-[#F4F4F6] dark:hover:bg-[#252532] active:scale-90 transition-all cursor-pointer"
            >
              {emoji}
            </button>
          ))
        ) : (
          <div className="col-span-7 py-6 text-center text-xs text-[#8E8E98]">
            No matching emojis found for &ldquo;{search}&rdquo;
          </div>
        )}
      </div>
    </div>
  );
};
