// The example shown the first time the editor opens.

export const EXAMPLE = `FUNCTION LinearSearch(list, target)
	FOR i = 0 TO LEN(list) - 1
		IF list[i] = target THEN
			RETURN i
		ENDIF
	ENDFOR
	RETURN -1
ENDFUNCTION

FUNCTION BubbleSort(list)
	REPEAT
		swapped = false
		FOR i = 0 TO LEN(list) - 2
			IF list[i] > list[i + 1] THEN
				temp = list[i]
				list[i] = list[i + 1]
				list[i + 1] = temp
				swapped = true
			ENDIF
		ENDFOR
	UNTIL swapped = false
	RETURN list
ENDFUNCTION
`;
